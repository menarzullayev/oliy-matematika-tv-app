import { HttpException, Inject, Logger } from "@nestjs/common";
import { INTERNAL_MESSAGE } from "../../common/exception.filter";
import { logger } from "../../common/logger";
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import type { Server, Socket } from "socket.io";
import { LiveService } from "../application/live.service";
import { DuelService } from "../application/duel.service";
import { LIVE_TOKENS, type LiveTokens } from "../application/live.repository";
import { isRefreshPayload } from "../../shared/domain/tokens";

interface AnswerResult {
  isCorrect: boolean;
  score: number;
}

interface AuthedSocket extends Socket {
  data: {
    userId?: string;
    role?: string;
    // [FIX-6] Idempotentlik: har savolga bitta javob (ulanish bo'yicha dedupe).
    liveAnswers?: Map<string, AnswerResult>;
    duelAnswers?: Map<string, AnswerResult>;
  };
}

/**
 * Live + Duel real-time gateway (Socket.IO).
 * - Handshake JWT auth: token `socket.handshake.auth.token` dan o'qiladi.
 * - Live: join_session / answer / leaderboard_update / session_end.
 * - Duel: duel_answer / duel_result (bot fallback service tarafida).
 * - Server-side scoring: is_correct hech qachon oldindan yuborilmaydi.
 *
 * Adapter: standart in-memory (bitta instans uchun yetarli). Redis adapter
 * ko'p-instans deploy'da qo'shiladi (MP-012).
 */
/** Text for the client: a message we wrote (an HttpException); any other error is internal, nothing more. */
function clientText(e: unknown): string {
  return e instanceof HttpException ? e.message : INTERNAL_MESSAGE;
}

@WebSocketGateway({
  cors: { origin: true, credentials: true },
})
export class LiveGateway implements OnGatewayConnection {
  private readonly logger = new Logger(LiveGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    @Inject(LIVE_TOKENS) private readonly tokens: LiveTokens,
    private readonly live: LiveService,
    private readonly duel: DuelService,
  ) {}

  handleConnection(client: AuthedSocket): void {
    const token =
      (client.handshake.auth?.token as string | undefined) ??
      client.handshake.headers.authorization?.replace(/^Bearer /, "");
    if (!token) {
      client.emit("auth_error", { message: "Token yo'q" });
      client.disconnect(true);
      return;
    }
    try {
      const payload = this.tokens.verify(token);
      // A refresh token is not an access token: refused like a bad token.
      if (isRefreshPayload(payload)) throw new Error("refresh token");
      client.data.userId = payload.sub;
      client.data.role = payload.role;
      // [O6] Har foydalanuvchi o'z shaxsiy xonasiga qo'shiladi — real duelda
      // raqibga "javob berdi" hodisasini shu xona orqali yetkazamiz.
      void client.join(`user:${payload.sub}`);
    } catch {
      client.emit("auth_error", { message: "Token noto'g'ri yoki eskirgan" });
      client.disconnect(true);
    }
  }

  /** A failed event: an internal error is logged with its text (event, session, user); the client gets clientText only. */
  private fail(
    client: AuthedSocket,
    event: string,
    emit: string,
    e: unknown,
    ctx: { sessionId?: string },
  ): void {
    if (!(e instanceof HttpException)) {
      logger.error(event, {
        userId: client.data.userId ?? null,
        sessionId: ctx.sessionId ?? null,
        error: e instanceof Error ? e.message : String(e),
        stack: e instanceof Error ? e.stack : undefined,
      });
    }
    client.emit(emit, { message: clientText(e) });
  }

  private userId(client: AuthedSocket): string {
    const id = client.data.userId;
    if (!id) {
      client.disconnect(true);
      throw new Error("unauthenticated");
    }
    return id;
  }

  private room(sessionId: string): string {
    return `session:${sessionId}`;
  }

  // ─────────────── Live events ───────────────
  @SubscribeMessage("join_session")
  async onJoin(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: { liveTestId: string },
  ) {
    try {
      const userId = this.userId(client);
      const res = await this.live.join(userId, body.liveTestId);
      await client.join(this.room(res.sessionId));
      client.emit("joined", res);
      await this.broadcastLeaderboard(res.sessionId);
      return res;
    } catch (e) {
      this.fail(client, "live_error", "live_error", e, { sessionId: body.liveTestId });
    }
  }

  /**
   * Client savolni ko'rsata boshlaganda chaqiradi — server shu paytdan
   * `perQuestionSeconds` deadline'ini hisoblaydi (ixtiyoriy, additive —
   * chaqirilmasa eski xatti-harakat: deadline yo'q).
   */
  @SubscribeMessage("question_view")
  async onQuestionView(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: { sessionId: string },
  ) {
    try {
      const userId = this.userId(client);
      await this.live.markQuestionView(userId, body.sessionId);
    } catch {
      /* jimgina o'tkazib yuboriladi — deadline ixtiyoriy funksiya */
    }
  }

  @SubscribeMessage("answer")
  async onAnswer(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody()
    body: { sessionId: string; questionId: string; optionId?: string; optionIds?: string[] },
  ) {
    try {
      const userId = this.userId(client);
      // [FIX-6] Takroriy javob (double-tap / race) — qayta ballamaymiz.
      const key = `${body.sessionId}:${body.questionId}`;
      const cache = (client.data.liveAnswers ??= new Map<string, AnswerResult>());
      const prev = cache.get(key);
      if (prev) {
        client.emit("answer_result", { ...prev, questionId: body.questionId, duplicate: true });
        return prev;
      }
      const res = await this.live.answer(
        userId,
        body.sessionId,
        body.questionId,
        body.optionIds ?? body.optionId!,
      );
      cache.set(key, res);
      client.emit("answer_result", { ...res, questionId: body.questionId }); // is_correct submit'dan keyin
      await this.broadcastLeaderboard(body.sessionId);
      return res;
    } catch (e) {
      this.fail(client, "live_error", "live_error", e, { sessionId: body.sessionId });
    }
  }

  @SubscribeMessage("complete")
  async onComplete(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: { sessionId: string },
  ) {
    try {
      const userId = this.userId(client);
      const res = await this.live.complete(userId, body.sessionId);
      client.emit("completed", res);
      await this.broadcastLeaderboard(body.sessionId);
      return res;
    } catch (e) {
      this.fail(client, "live_error", "live_error", e, { sessionId: body.sessionId });
    }
  }

  @SubscribeMessage("session_end")
  async onSessionEnd(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: { sessionId: string },
  ) {
    try {
      const userId = this.userId(client);
      // [Y3] endSession'ning o'zi admin/superadmin rolini talab qiladi.
      const res = await this.live.endSession(userId, body.sessionId);
      this.server.to(this.room(body.sessionId)).emit("session_ended", res);
      return res;
    } catch (e) {
      this.fail(client, "live_error", "live_error", e, { sessionId: body.sessionId });
    }
  }

  private async broadcastLeaderboard(sessionId: string): Promise<void> {
    const board = await this.live.leaderboard(sessionId);
    this.server.to(this.room(sessionId)).emit("leaderboard_update", board);
  }

  // ─────────────── Duel events ───────────────
  @SubscribeMessage("duel_answer")
  async onDuelAnswer(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody()
    body: { duelId: string; questionId: string; optionId?: string; optionIds?: string[] },
  ) {
    try {
      const userId = this.userId(client);
      // [FIX-6] Takroriy duel javobi — idempotent.
      const key = `${body.duelId}:${body.questionId}`;
      const cache = (client.data.duelAnswers ??= new Map<string, AnswerResult>());
      const prev = cache.get(key);
      if (prev) {
        client.emit("duel_answer_result", {
          ...prev,
          questionId: body.questionId,
          duplicate: true,
        });
        return prev;
      }
      const res = await this.duel.answer(
        userId,
        body.duelId,
        body.questionId,
        body.optionIds ?? body.optionId!,
      );
      cache.set(key, res);
      client.emit("duel_answer_result", { ...res, questionId: body.questionId });
      // [O6] Real duel — raqibga "javob berdi" broadcast (KALITSIZ, ball emas:
      // adolat saqlanadi, faqat "raqib shu savolga javob berdi" holati).
      if (res.opponentId) {
        this.server
          .to(`user:${res.opponentId}`)
          .emit("duel_opponent_answered", { duelId: body.duelId, questionId: body.questionId });
      }
      return res;
    } catch (e) {
      this.fail(client, "duel_error", "duel_error", e, { sessionId: body.duelId });
    }
  }
  // [P13] "duel_result" socket handleri OLIB TASHLANDI — client duelni REST
  // (POST /duels/:id/finish) orqali yakunlaydi, socket variantini hech qachon
  // chaqirmaydi (o'lik kod + ortiqcha yuza).
}
