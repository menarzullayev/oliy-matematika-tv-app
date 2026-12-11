import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from "@nestjs/common";
import { logger } from "./logger";
import { notifyAdmin } from "./notify";

interface MinimalRequest {
  url?: string;
  originalUrl?: string;
  method?: string;
}
interface MinimalResponse {
  status(code: number): { json(body: unknown): void };
}

/**
 * Global xato filtri [ADR-0024].
 * - Barcha xatolarni struktura bilan log qiladi.
 * - 500 (server) xatolarda admin(lar)ga Telegram alert yuboradi (best-effort, bloklamaydi).
 * - Javob konverti ResponseInterceptor bilan bir xil: { status_code, data, message }.
 */
/** The answer text for an internal error: nothing about what failed. */
export const INTERNAL_MESSAGE = "Internal server error";

/** Reports a server error (5xx) outside the filter, e.g. to Sentry. The filter does not import Sentry itself. */
export type ErrorReporter = (exception: unknown) => void;

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly report: ErrorReporter = () => undefined) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    // Faqat HTTP kontekstда ishlaymiz; WS/RPC o'z filtrlari bilan boshqariladi.
    if (host.getType() !== "http") {
      logger.error("non_http_exception", {
        type: host.getType(),
        message: exception instanceof Error ? exception.message : String(exception),
      });
      throw exception;
    }
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<MinimalResponse>();
    const req = ctx.getRequest<MinimalRequest>();

    // body-parser (http-errors) 4xx xatolari HttpException EMAS: 413/400 ni 500 qilib yubormaymiz
    // (aks holda katta/buzuq tana bilan admin Telegram alert'ini spam qilish mumkin).
    const ex = exception as { status?: unknown; statusCode?: unknown; expose?: unknown } | null;
    const parserStatus = ex && typeof ex === "object" ? Number(ex.status ?? ex.statusCode) : NaN;
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : isZodError(exception)
          ? HttpStatus.BAD_REQUEST
          : Number.isInteger(parserStatus) &&
              parserStatus >= 400 &&
              parserStatus < 500 &&
              ex?.expose === true
            ? parserStatus
            : HttpStatus.INTERNAL_SERVER_ERROR;

    // The real text goes to the log and to the admin alert. The client gets it only when we wrote it:
    // an HttpException (or a 4xx from body-parser that is safe to show). Any other error is internal, and its
    // text (a Prisma call with its arguments, an SQL error) never leaves the server.
    const message = isZodError(exception) ? zodMessage(exception) : this.extractMessage(exception);
    const clientMessage =
      exception instanceof HttpException || status < 500 ? message : INTERNAL_MESSAGE;
    const path = req?.originalUrl ?? req?.url ?? "";
    const method = req?.method ?? "";
    // Ids only (no names or phone numbers): they tie an error line to its request and to its user.
    const ids = {
      request_id: (req as { id?: string } | undefined)?.id,
      user_id: (req as { user?: { sub?: unknown } } | undefined)?.user?.sub,
    };

    if (status >= 500) {
      logger.error("unhandled_exception", {
        ...ids,
        status,
        method,
        path,
        message,
        stack: exception instanceof Error ? exception.stack : undefined,
      });
      this.report(exception);
      // Non-blocking: alert javobni kechiktirmaydi.
      void notifyAdmin(
        `🚨 <b>Oliy Matematika TV API 500</b>\n${method} ${path}\n<code>${escapeHtml(message)}</code>`,
      );
    } else {
      logger.warn("http_exception", { ...ids, status, method, path, message });
    }

    res.status(status).json({ status_code: status, data: null, message: clientMessage });
  }

  private extractMessage(exception: unknown): string {
    if (exception instanceof HttpException) {
      const r = exception.getResponse();
      if (typeof r === "string") return r;
      if (r && typeof r === "object" && "message" in r) {
        const m = r.message;
        return Array.isArray(m) ? m.join(", ") : String(m);
      }
      return exception.message;
    }
    if (exception instanceof Error) return exception.message;
    return INTERNAL_MESSAGE;
  }
}

/** A request body that does not fit its schema. Duck-typed: the zod instance may differ from the one the schema uses. */
function isZodError(e: unknown): e is { issues: { path: PropertyKey[]; message: string }[] } {
  return (
    e instanceof Error && e.name === "ZodError" && Array.isArray((e as { issues?: unknown }).issues)
  );
}

/** "path: message" for each issue, joined with ", ". The received value is never included. */
function zodMessage(e: { issues: { path: PropertyKey[]; message: string }[] }): string {
  return e.issues
    .map((i) => (i.path.length ? `${i.path.map(String).join(".")}: ${i.message}` : i.message))
    .join(", ");
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
