ALTER TABLE "OrderConfirmation"
  ADD COLUMN "approvedAt" TIMESTAMP(3),
  ADD COLUMN "approvedOverBudget" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "approvedHighValue" BOOLEAN NOT NULL DEFAULT false;
