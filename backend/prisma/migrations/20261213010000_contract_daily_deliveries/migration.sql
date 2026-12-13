-- CreateEnum
CREATE TYPE "ContractDeliveryStatus" AS ENUM ('DELIVERED', 'SKIPPED');

-- AlterTable
ALTER TABLE "MilkContract" ADD COLUMN "settledAt" TIMESTAMPTZ(3),
ADD COLUMN "settledQuantity" DECIMAL(12,3),
ADD COLUMN "settledAmount" DECIMAL(12,2),
ADD COLUMN "settlementNote" TEXT,
ADD COLUMN "paidAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "ContractDelivery" (
    "id" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "deliveryDate" DATE NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "status" "ContractDeliveryStatus" NOT NULL DEFAULT 'DELIVERED',
    "note" TEXT,
    "recordedById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ContractDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ContractDelivery_contractId_deliveryDate_key" ON "ContractDelivery"("contractId", "deliveryDate");

-- CreateIndex
CREATE INDEX "ContractDelivery_deliveryDate_status_idx" ON "ContractDelivery"("deliveryDate", "status");

-- AddForeignKey
ALTER TABLE "ContractDelivery" ADD CONSTRAINT "ContractDelivery_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "MilkContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Constraints Prisma cannot express
ALTER TABLE "ContractDelivery" ADD CONSTRAINT contract_delivery_quantity CHECK (("status" = 'SKIPPED' AND "quantity" = 0) OR ("status" = 'DELIVERED' AND "quantity" > 0));
ALTER TABLE "MilkContract" ADD CONSTRAINT contract_settlement CHECK ("settledAt" IS NULL OR ("settledQuantity" IS NOT NULL AND "settledAmount" IS NOT NULL));
ALTER TABLE "MilkContract" ADD CONSTRAINT contract_paid CHECK ("paidAt" IS NULL OR "settledAt" IS NOT NULL);
