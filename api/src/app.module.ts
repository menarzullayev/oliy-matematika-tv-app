import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule, seconds } from "@nestjs/throttler";
import { PrismaModule } from "./prisma/prisma.module";
import { RedisModule } from "./redis/redis.module";
import { AuthModule } from "./auth/auth.module";
import { TestsModule } from "./tests/tests.module";
import { RaschModule } from "./rasch/rasch.module";
import { SimulatorModule } from "./simulator/simulator.module";
import { CoursesModule } from "./courses/courses.module";
import { LiveModule } from "./live/live.module";
import { MaterialsModule } from "./materials/materials.module";
import { PaymentModule } from "./payment/payment.module";
import { PricingModule } from "./pricing/pricing.module";
import { SolverModule } from "./solver/solver.module";
import { BrandModule } from "./brand/brand.module";
import { LibraryModule } from "./library/library.module";
import { ExamReportsModule } from "./exam-reports/exam-reports.module";
import { CertificatesModule } from "./certificates/certificates.module";
import { UserModule } from "./user/user.module";
import { AdminModule } from "./admin/admin.module";
import { AiModule } from "./ai/ai.module";
import { WebhookModule } from "./webhook/webhook.module";
import { HealthController } from "./health/health.controller";

@Module({
  imports: [
    // Global rate-limit [ADR-0030]: default 60 so'rov/daqiqa har IP.
    // Nozik endpoint'lar (auth/login, payment) o'z `@Throttle` bilan qattiqroq.
    ThrottlerModule.forRoot([
      { name: "default", ttl: seconds(60), limit: Number(process.env.THROTTLE_LIMIT) || 60 },
    ]),
    PrismaModule,
    RedisModule,
    AuthModule,
    TestsModule,
    RaschModule,
    SimulatorModule,
    CoursesModule,
    LiveModule,
    MaterialsModule,
    PaymentModule,
    PricingModule,
    SolverModule,
    BrandModule,
    LibraryModule,
    ExamReportsModule,
    CertificatesModule,
    UserModule,
    AdminModule,
    AiModule,
    WebhookModule,
  ],
  controllers: [HealthController],
  providers: [
    // Rate-limit'ni global qo'llaymiz [ADR-0030].
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
