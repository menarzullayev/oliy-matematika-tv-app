import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { TestsService } from "./application/tests.service";
import { PracticeService } from "./application/practice.service";
import { TESTS_CACHE, TESTS_NOTIFIER, TESTS_REPOSITORY } from "./application/tests.repository";
import { PrismaTestsRepository } from "./infrastructure/prisma-tests.repository";
import { RedisTestsCache } from "./infrastructure/redis-tests.cache";
import { TelegramTestsNotifier } from "./infrastructure/telegram-tests.notifier";
import { TestsController } from "./presentation/tests.controller";
import { PracticeController } from "./presentation/practice.controller";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [
    TestsService,
    PracticeService,
    { provide: TESTS_REPOSITORY, useClass: PrismaTestsRepository },
    { provide: TESTS_CACHE, useClass: RedisTestsCache },
    { provide: TESTS_NOTIFIER, useClass: TelegramTestsNotifier },
    JwtGuard,
  ],
  controllers: [TestsController, PracticeController],
})
export class TestsModule {}
