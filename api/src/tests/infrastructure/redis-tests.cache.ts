import { Injectable } from "@nestjs/common";
import { RedisService } from "../../redis/redis.service";
import type { TestsCache } from "../application/tests.repository";

/** Cache-aside adapter of the tests port: the Redis cache of the test list (falls back to the loader without Redis). */
@Injectable()
export class RedisTestsCache implements TestsCache {
  constructor(private readonly redis: RedisService) {}

  cached<T>(key: string, ttlSec: number, loader: () => Promise<T>): Promise<T> {
    return this.redis.cached(key, ttlSec, loader);
  }
}
