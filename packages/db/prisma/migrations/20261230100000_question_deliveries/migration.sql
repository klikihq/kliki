-- AlterTable
ALTER TABLE "WebhookDelivery" ADD COLUMN "questionId" TEXT;

-- CreateIndex
CREATE INDEX "WebhookDelivery_questionId_idx" ON "WebhookDelivery"("questionId");
