import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import { UserService as UserServiceCore } from "./application/user.service";
import { PrismaUserRepository } from "./infrastructure/prisma-user.repository";
import { RedisAvatarCache, TelegramAvatarSource } from "./infrastructure/user-telegram.adapters";

/**
 * Composition root of the user feature: the application service with its adapters wired in.
 * Nest injects this class into the controllers; the path also stays where the old service was.
 */
@Injectable()
export class UserService extends UserServiceCore {
  constructor(prisma: PrismaService, redis: RedisService) {
    super(
      new PrismaUserRepository(prisma),
      new RedisAvatarCache(redis),
      new TelegramAvatarSource(),
    );
  }
}
