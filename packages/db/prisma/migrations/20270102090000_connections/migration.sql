-- AlterTable
ALTER TABLE "Webhook" ADD COLUMN     "config" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'webhook';

-- AlterTable
ALTER TABLE "WebhookDelivery" ADD COLUMN     "detail" TEXT;
