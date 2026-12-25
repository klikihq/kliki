-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "ai" TEXT,
ADD COLUMN     "silencedAt" TIMESTAMPTZ(3),
ADD COLUMN     "voiceId" TEXT;

-- CreateTable
CREATE TABLE "SpeechSettings" (
    "workspaceId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "baseUrl" TEXT,
    "model" TEXT NOT NULL,
    "key" TEXT,
    "keyHint" TEXT,
    "listenUrl" TEXT,
    "listenModel" TEXT,
    "price" DOUBLE PRECISION NOT NULL,
    "monthlyLimit" DOUBLE PRECISION NOT NULL,
    "monthlyCharacters" INTEGER NOT NULL,
    "cloning" BOOLEAN NOT NULL DEFAULT false,
    "termsAcceptedById" TEXT,
    "termsAcceptedAt" TIMESTAMPTZ(3),
    "words" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SpeechSettings_pkey" PRIMARY KEY ("workspaceId")
);

-- CreateTable
CREATE TABLE "SpeechUse" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT,
    "demoId" TEXT,
    "voiceId" TEXT,
    "characters" INTEGER NOT NULL,
    "costMicros" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpeechUse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Voice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lang" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "providerVoiceId" TEXT,
    "everyone" BOOLEAN NOT NULL DEFAULT false,
    "sharedWith" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "keepWhenLeaving" BOOLEAN NOT NULL DEFAULT false,
    "consent" TEXT NOT NULL,
    "consentedAt" TIMESTAMPTZ(3) NOT NULL,
    "withdrawnAt" TIMESTAMPTZ(3),
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Voice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VoiceDeletion" (
    "voiceId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "baseUrl" TEXT,
    "key" TEXT,
    "providerVoiceId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "nextTryAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VoiceDeletion_pkey" PRIMARY KEY ("voiceId")
);

-- CreateTable
CREATE TABLE "VoiceChallenge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "lang" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "words" TEXT[],
    "usedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VoiceChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SpeechUse_workspaceId_createdAt_idx" ON "SpeechUse"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "SpeechUse_voiceId_idx" ON "SpeechUse"("voiceId");

-- CreateIndex
CREATE INDEX "Voice_workspaceId_status_idx" ON "Voice"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "Voice_userId_idx" ON "Voice"("userId");

-- CreateIndex
CREATE INDEX "VoiceDeletion_nextTryAt_idx" ON "VoiceDeletion"("nextTryAt");

-- CreateIndex
CREATE INDEX "VoiceChallenge_createdAt_idx" ON "VoiceChallenge"("createdAt");

-- CreateIndex
CREATE INDEX "Asset_voiceId_idx" ON "Asset"("voiceId");

-- AddForeignKey
ALTER TABLE "SpeechSettings" ADD CONSTRAINT "SpeechSettings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpeechUse" ADD CONSTRAINT "SpeechUse_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

