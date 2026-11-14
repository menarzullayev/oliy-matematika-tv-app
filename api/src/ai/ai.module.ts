import { Module } from "@nestjs/common";
import { AiQueueService } from "./ai-queue.service";
import { AiSolveService } from "./ai-solve.service";

@Module({ providers: [AiQueueService, AiSolveService], exports: [AiQueueService, AiSolveService] })
export class AiModule {}
