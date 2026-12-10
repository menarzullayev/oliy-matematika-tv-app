import { Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { PrizeService } from "../application/prize.service";

/** Weekly prize snapshot trigger: on boot (a week may have ended during a deploy) and every 30 minutes. */
@Injectable()
export class PrizeSnapshotJob implements OnModuleInit {
  private readonly logger = new Logger(PrizeSnapshotJob.name);

  constructor(private readonly prize: PrizeService) {}

  onModuleInit(): void {
    void this.run().catch((e) => this.logger.warn(`boot snapshot xato: ${(e as Error).message}`));
  }

  @Cron(CronExpression.EVERY_30_MINUTES, { name: "weekly-prize-snapshot" })
  async run(): Promise<void> {
    const res = await this.prize.snapshotIfDue();
    if (res.created) this.logger.log(`weekly snapshot: ${res.winners} g'olib (hafta ${res.week})`);
  }
}
