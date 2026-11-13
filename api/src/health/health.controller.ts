import { Controller, Get } from "@nestjs/common";
import { RedisService } from "../redis/redis.service";

@Controller("health")
export class HealthController {
  constructor(private readonly redis: RedisService) {}

  @Get()
  async health() {
    // Redis ixtiyoriy [MP-012]: ulanган bo'lsa "up", aks holda "disabled".
    const pong = await this.redis.ping();
    return {
      status: "ok",
      service: "oliymat-api",
      redis: pong === "PONG" ? "up" : "disabled",
      ts: Date.now(),
    };
  }
}
