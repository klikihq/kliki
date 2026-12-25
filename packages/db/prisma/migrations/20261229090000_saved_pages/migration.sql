-- AlterTable
ALTER TABLE "RecordingStep" ADD COLUMN     "pageAssetId" TEXT,
ADD COLUMN     "pageElement" INTEGER;

-- CreateTable
CREATE TABLE "PageFile" (
    "workspaceId" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "wantedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PageFile_pkey" PRIMARY KEY ("workspaceId","hash")
);

-- CreateTable
CREATE TABLE "PageFileUse" (
    "assetId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "hash" TEXT NOT NULL,

    CONSTRAINT "PageFileUse_pkey" PRIMARY KEY ("assetId","hash")
);

-- CreateIndex
CREATE INDEX "PageFileUse_workspaceId_hash_idx" ON "PageFileUse"("workspaceId", "hash");

-- AddForeignKey
ALTER TABLE "PageFile" ADD CONSTRAINT "PageFile_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PageFileUse" ADD CONSTRAINT "PageFileUse_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PageFileUse" ADD CONSTRAINT "PageFileUse_workspaceId_hash_fkey" FOREIGN KEY ("workspaceId", "hash") REFERENCES "PageFile"("workspaceId", "hash") ON DELETE CASCADE ON UPDATE CASCADE;

