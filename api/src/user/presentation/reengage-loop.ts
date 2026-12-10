import { Injectable, Logger } from "@nestjs/common";
import { ReengageService } from "../application/reengage.service";

/** [№14] Hourly re-engagement tick. Started from main.ts only when REENGAGE_ENABLED=1. */
@Injectable()
export class ReengageLoop {
  private readonly logger = new Logger(ReengageLoop.name);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly reengage: ReengageService) {}

  /** API ishga tushganda soatlik tsikl (cron paket kerak emas). */
  start(): void {
    if (this.timer || process.env.REENGAGE_ENABLED !== "1") return;
    this.timer = setInterval(
      () => void this.reengage.runOnce().catch(() => undefined),
      60 * 60_000,
    );
    this.logger.log("reengage cron yoqildi (soatlik)");
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
