import { Injectable, OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { prismaOptions } from "../../prisma/client-options.cjs";

/**
 * Soft-delete siyosati [ADR-0014, MP-005]:
 *  1) ENFORCED qatlam — har bir kontent so'rovi `where: { isDeleted: false }` ni
 *     ANIQ uzatadi. Barcha servislar audit qilingan (MP-005/MP-096): 45+ o'qish
 *     filtrlangan, hech biri o'chirilgan qatorni ochmaydi.
 *  2) "GLOBAL SCOPE" mexanizmi — `prisma/soft-delete.ts` da `applySoftDeleteWhere`
 *     (sof funksiya, unit-test) + `softDeleteExtension()` (`$extends` query
 *     kengaytmasi). Ular kelajakda yangi servislar uchun avtomatik himoya beradi.
 *
 * PrismaService jonli klient sifatida oddiy qoldirildi — bitta-instans deploy'da
 * aniq filtrlar yetarli va eng past risk (jonli DB'ni buzmaydi).
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  constructor() {
    super(prismaOptions());
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }
}
