-- CreateTable
CREATE TABLE "VideoTemplate" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "board" JSONB NOT NULL,
    "assetIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VideoTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VideoLink" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "demoId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "filmId" TEXT NOT NULL,
    "posterId" TEXT NOT NULL,
    "seconds" DOUBLE PRECISION NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "subtitles" TEXT NOT NULL DEFAULT '',
    "aiVoice" BOOLEAN NOT NULL DEFAULT false,
    "soundIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "opened" INTEGER NOT NULL DEFAULT 0,
    "played" INTEGER NOT NULL DEFAULT 0,
    "finished" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VideoLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VideoTemplate_workspaceId_createdAt_idx" ON "VideoTemplate"("workspaceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "VideoLink_code_key" ON "VideoLink"("code");

-- CreateIndex
CREATE INDEX "VideoLink_demoId_createdAt_idx" ON "VideoLink"("demoId", "createdAt");

-- CreateIndex
CREATE INDEX "VideoLink_workspaceId_idx" ON "VideoLink"("workspaceId");

-- AddForeignKey
ALTER TABLE "VideoTemplate" ADD CONSTRAINT "VideoTemplate_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VideoLink" ADD CONSTRAINT "VideoLink_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VideoLink" ADD CONSTRAINT "VideoLink_demoId_fkey" FOREIGN KEY ("demoId") REFERENCES "Demo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
