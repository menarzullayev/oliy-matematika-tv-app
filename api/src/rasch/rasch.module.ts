import { Module } from "@nestjs/common";
import { RaschService } from "./application/rasch.service";
import { RASCH_REPOSITORY } from "./application/rasch.repository";
import { PrismaRaschRepository } from "./infrastructure/prisma-rasch.repository";

/** Rasch feature: the service is exported for the tests feature (GET /attempts/:id/rasch stays in the tests controller). */
@Module({
  providers: [RaschService, { provide: RASCH_REPOSITORY, useClass: PrismaRaschRepository }],
  exports: [RaschService],
})
export class RaschModule {}
