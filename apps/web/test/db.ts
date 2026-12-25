import { randomUUID } from 'node:crypto';
import { db } from '@kliki/db';

/** Refuses to wipe anything but a *_test database. */
export async function resetDatabase() {
  const url = process.env['DATABASE_URL'] ?? '';
  if (!/\/[^/?]+_test(\?|$)/.test(url)) {
    throw new Error(
      'Integration tests need TEST_DATABASE_URL pointing at a database whose name ends in _test',
    );
  }
  await db.$executeRawUnsafe(
    'TRUNCATE "Folder", "SpeechSettings", "SpeechUse", "Voice", "VoiceDeletion", "VoiceChallenge", "ApiKey", "Assistant", "AssistantQuestion", "RecordingAction", "RecordingRun", "BrowserSession", "AiUsage", "AiSettings", "WebhookDelivery", "Webhook", "FormResponse", "ViewEvent", "ViewSession", "ShareLink", "AuditLog", "RecordingStep", "Recording", "RecordingGrant", "RecordingDevice", "AllowedDomain", "Theme", "StorageTombstone", "AssetVariant", "Asset", "CollabDocument", "DemoVersion", "Demo", "Invite", "Member", "Workspace", "Session", "Account", "Verification", "RateLimit", "User" CASCADE',
  );
}

export async function makeUser(name: string) {
  return db.user.create({
    data: {
      id: randomUUID(),
      name,
      email: `${name.toLowerCase()}-${randomUUID().slice(0, 8)}@example.com`,
    },
  });
}
