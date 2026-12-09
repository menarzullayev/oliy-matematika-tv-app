import { Injectable } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { LiveSchedulerService } from "../application/live-scheduler.service";

/** Cron trigger of the live scheduler (every minute). The work is in LiveSchedulerService. */
@Injectable()
export class LiveSchedulerJob {
  constructor(private readonly scheduler: LiveSchedulerService) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: "live-session-tick" })
  tick(): Promise<void> {
    return this.scheduler.tick();
  }
}
