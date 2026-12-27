-- CreateTable
CREATE TABLE "DemoVideo" (
    "id" TEXT NOT NULL,
    "demoId" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "board" JSONB NOT NULL,
    "assetIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DemoVideo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DemoVideo_demoId_language_key" ON "DemoVideo"("demoId", "language");

-- AddForeignKey
ALTER TABLE "DemoVideo" ADD CONSTRAINT "DemoVideo_demoId_fkey" FOREIGN KEY ("demoId") REFERENCES "Demo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
