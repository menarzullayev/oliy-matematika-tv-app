import { Injectable } from "@nestjs/common";
import type { TgFrom } from "@malakapro/bot-core";
import { PrismaService } from "../../prisma/prisma.service";
import { cleanStartParam, profileFields } from "../../shared/domain/telegram-profile";

/** Bot hodisalarini (/start, bloklash) foydalanuvchi yozuviga yozadi. */
@Injectable()
export class TelegramCaptureService {
  constructor(private readonly prisma: PrismaService) {}

  async recordStart(from: TgFrom, rawParam: string): Promise<void> {
    const telegramId = String(from.id);
    const param = cleanStartParam(rawParam);
    const now = new Date();
    const roots = (process.env.ROOT_TELEGRAM_IDS ?? "").split(",").map((s) => s.trim());
    const common = profileFields(from);
    await this.prisma.user.upsert({
      where: { telegramId },
      create: {
        telegramId,
        ...common,
        language: "uz",
        role: roots.includes(telegramId) ? "superadmin" : "user",
        firstStartParam: param,
        lastStartParam: param,
        firstStartAt: now,
        lastStartAt: now,
        startCount: 1,
        botBlockedAt: null,
      },
      update: {
        ...common,
        lastStartAt: now,
        startCount: { increment: 1 },
        botBlockedAt: null, // /start bosgan — bot bloklanmagan
        ...(param ? { lastStartParam: param } : {}),
      },
    });
  }

  async setBlocked(telegramId: number, blocked: boolean): Promise<void> {
    await this.prisma.user.updateMany({
      where: { telegramId: String(telegramId) },
      data: { botBlockedAt: blocked ? new Date() : null },
    });
  }
}
