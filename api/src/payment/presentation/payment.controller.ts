import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import { Throttle, seconds } from "@nestjs/throttler";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { createRequestDto, parseDto } from "./payment.dto";
import { PaymentService } from "../application/payment.service";

@UseGuards(JwtGuard)
@Controller("payment")
export class PaymentController {
  constructor(private readonly payment: PaymentService) {}

  @Get("tiers")
  tiers(@Query("lang") lang = "uz") {
    return this.payment.tiers(lang);
  }

  @Get("instructions")
  instructions(@Query("tier") tier = "standart", @Query("lang") lang = "uz") {
    return this.payment.instructions(tier, lang);
  }

  @Get("status")
  status(@Req() req: { user: { sub: string } }) {
    return this.payment.myStatus(req.user.sub);
  }

  // To'lov so'rovi anti-spam [ADR-0030]: 5 so'rov/daqiqa.
  @Throttle({
    default: { limit: Number(process.env.PAYMENT_THROTTLE_LIMIT) || 5, ttl: seconds(60) },
  })
  @Post("requests")
  create(@Req() req: { user: { sub: string } }, @Body() body: unknown) {
    return this.payment.createRequest(req.user.sub, parseDto(createRequestDto, body));
  }

  @Get("requests")
  myRequests(@Req() req: { user: { sub: string } }) {
    return this.payment.myRequests(req.user.sub);
  }

  @Get("requests/:id/receipt")
  receipt(@Req() req: { user: { sub: string } }, @Param("id") id: string) {
    return this.payment.receiptUrl(req.user.sub, id);
  }
}
