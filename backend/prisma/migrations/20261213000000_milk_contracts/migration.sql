-- CreateEnum
CREATE TYPE "ContractStatus" AS ENUM ('DRAFT', 'ACTIVE', 'EXPIRED', 'TERMINATED', 'RENEWED');

-- CreateTable
CREATE TABLE "MilkContract" (
    "id" UUID NOT NULL,
    "contractNumber" SERIAL NOT NULL,
    "customerId" UUID NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "building" TEXT NOT NULL,
    "block" TEXT,
    "floor" TEXT NOT NULL,
    "apartment" TEXT NOT NULL,
    "productId" UUID NOT NULL,
    "productName" TEXT NOT NULL,
    "unitLabel" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "totalValue" DECIMAL(12,2) NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "paymentArrangement" TEXT NOT NULL,
    "deliveryArrangement" TEXT,
    "deliveryDays" TEXT,
    "status" "ContractStatus" NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "renewedFromId" UUID,
    "renewalDate" TIMESTAMPTZ(3),
    "terminatedAt" TIMESTAMPTZ(3),
    "terminationReason" TEXT,
    "createdById" UUID,
    "updatedById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MilkContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContractHistory" (
    "id" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "changedById" UUID,
    "changedByName" TEXT NOT NULL,
    "note" TEXT,
    "details" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContractHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MilkContract_contractNumber_key" ON "MilkContract"("contractNumber");

-- CreateIndex
CREATE INDEX "MilkContract_status_endDate_idx" ON "MilkContract"("status", "endDate");

-- CreateIndex
CREATE INDEX "MilkContract_customerId_idx" ON "MilkContract"("customerId");

-- CreateIndex
CREATE INDEX "MilkContract_renewedFromId_idx" ON "MilkContract"("renewedFromId");

-- CreateIndex
CREATE INDEX "ContractHistory_contractId_createdAt_idx" ON "ContractHistory"("contractId", "createdAt");

-- AddForeignKey
ALTER TABLE "MilkContract" ADD CONSTRAINT "MilkContract_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MilkContract" ADD CONSTRAINT "MilkContract_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MilkContract" ADD CONSTRAINT "MilkContract_renewedFromId_fkey" FOREIGN KEY ("renewedFromId") REFERENCES "MilkContract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractHistory" ADD CONSTRAINT "ContractHistory_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "MilkContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Constraints Prisma cannot express
ALTER TABLE "MilkContract" ADD CONSTRAINT contract_values CHECK ("quantity" > 0 AND "unitPrice" >= 0 AND "totalValue" >= 0);
ALTER TABLE "MilkContract" ADD CONSTRAINT contract_dates CHECK ("endDate" >= "startDate");
ALTER TABLE "MilkContract" ADD CONSTRAINT contract_total CHECK ("totalValue" = ROUND("quantity" * "unitPrice", 2));
