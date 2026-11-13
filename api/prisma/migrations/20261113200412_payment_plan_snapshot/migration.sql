-- AlterTable
ALTER TABLE "payment_requests" ADD COLUMN "duration_days" INTEGER;
ALTER TABLE "payment_requests" ADD COLUMN "list_price" INTEGER;
ALTER TABLE "payment_requests" ADD COLUMN "plan_code" TEXT;
ALTER TABLE "payment_requests" ADD COLUMN "promo_code" TEXT;
