import type { Prisma } from '@kliki/db';

/** Taking a voice back, whoever or whatever causes it. The rest is in voices.ts. */

type Tx = Prisma.TransactionClient;

/** A creation that takes longer than this was cut off. */
export const CREATING_MINUTES = 10;

/**
 * Ends a voice: nothing new can be made with it from here on, and it waits to be deleted at the
 * provider. Without keepAudio, what it said in demos is deleted too; the words stay.
 */
export async function withdraw(tx: Tx, voiceId: string, options: { keepAudio: boolean }) {
  const before = await tx.voice.findUniqueOrThrow({ where: { id: voiceId } });
  const { count } = await tx.voice.updateMany({
    where: { id: voiceId, status: { not: 'withdrawn' } },
    data: { status: 'withdrawn', withdrawnAt: new Date(), everyone: false, sharedWith: [] },
  });
  if (!count) return;
  const settings = await tx.speechSettings.findUnique({
    where: { workspaceId: before.workspaceId },
  });
  const making = before.status === 'creating' && !before.providerVoiceId;
  if (settings)
    await tx.voiceDeletion.create({
      data: {
        voiceId,
        workspaceId: before.workspaceId,
        provider: settings.provider,
        baseUrl: settings.baseUrl,
        key: settings.key,
        providerVoiceId: before.providerVoiceId,
        // If it is just being made, the provider may not know it yet. Whoever makes it says so.
        nextTryAt: new Date(Date.now() + (making ? CREATING_MINUTES * 60_000 : 0)),
      },
    });
  if (!options.keepAudio) await silence(tx, voiceId);
}

/** Deletes everything a voice has said. Demos keep the words. */
export async function silence(tx: Tx, voiceId: string) {
  const assets = await tx.asset.findMany({ where: { voiceId }, select: { id: true, key: true } });
  if (!assets.length) return;
  await tx.storageTombstone.createMany({
    data: assets.map(({ key }) => ({ key })),
    skipDuplicates: true,
  });
  await tx.asset.updateMany({
    where: { id: { in: assets.map((a) => a.id) } },
    data: { silencedAt: new Date(), ai: null, voiceId: null, bytes: 0 },
  });
  // Nobody can take a voice out of a finished film, so shared films with it go.
  const films = { soundIds: { hasSome: assets.map((a) => a.id) } };
  const links = await tx.videoLink.findMany({ where: films, select: { filmId: true } });
  const files = { id: { in: links.map((l) => l.filmId) } };
  const keys = await tx.asset.findMany({ where: files, select: { key: true } });
  await tx.storageTombstone.createMany({ data: keys, skipDuplicates: true });
  await tx.videoLink.deleteMany({ where: films });
  await tx.asset.deleteMany({ where: files });
}

/** For when a person leaves, or the workspace or its provider goes. */
export async function withdrawAll(tx: Tx, where: { workspaceId: string; userId?: string }) {
  // Whoever is just making a voice finishes first, or finds the settings changed. A person who
  // leaves is held up the same way by their membership, which is deleted before this.
  if (!where.userId)
    await tx.$queryRaw`SELECT 1 FROM "SpeechSettings" WHERE "workspaceId" = ${where.workspaceId} FOR UPDATE`;
  const voices = await tx.voice.findMany({
    where: { ...where, status: { not: 'withdrawn' } },
    select: { id: true, keepWhenLeaving: true },
  });
  for (const voice of voices) await withdraw(tx, voice.id, { keepAudio: voice.keepWhenLeaving });
}
