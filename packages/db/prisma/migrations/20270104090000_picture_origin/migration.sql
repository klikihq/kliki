-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "originId" TEXT;

-- CreateIndex
CREATE INDEX "Asset_originId_idx" ON "Asset"("originId");
