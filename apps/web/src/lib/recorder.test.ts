import { createHash, randomUUID } from 'node:crypto';
import { db } from '@kliki/db';
import { docFromUpdate, readDemo } from '@kliki/doc';
import type { RecordedStep } from '@kliki/schema';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeUser, resetDatabase } from '../../test/db';
import { makePng, setupTempStorage } from '../../test/files';
import { runFileCleanup } from './cleanup';
import {
  addRecordedStep,
  approveRecorder,
  deviceForToken,
  finishRecording,
  recorderWorkspaces,
  redeemCode,
  revokeRecorder,
  startRecording,
} from './recorder';
import { createWorkspace } from './workspaces';

setupTempStorage();
beforeEach(resetDatabase);

const verifier = 'v'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('base64url');

async function connected(name = 'Rae') {
  const user = await makeUser(name);
  const workspace = await createWorkspace(user.id, `${name}'s team`);
  const token = await redeemCode(await approveRecorder(user.id, 'Chrome', challenge), verifier);
  const device = (await deviceForToken(token))!;
  return { user, workspace, token, device, actor: { userId: user.id, deviceId: device.id } };
}

function step(index: number, more: Partial<RecordedStep> = {}): RecordedStep {
  return {
    id: randomUUID(),
    index,
    action: 'click',
    click: { x: 20, y: 30 },
    box: { x: 15, y: 28, w: 10, h: 4 },
    label: `Button ${index}`,
    role: 'button',
    pageTitle: 'App',
    viewport: { width: 1280, height: 800, scale: 2 },
    caption: `Click Button ${index}.`,
    uncertain: false,
    ...more,
  };
}

describe('connecting a recorder', () => {
  it('gives one token per code, only to whoever holds the secret', async () => {
    const user = await makeUser('Ona');
    const code = await approveRecorder(user.id, 'Chrome', challenge);
    await expect(redeemCode(code, 'x'.repeat(43))).rejects.toThrow('bad_code');
    // A failed try uses the code up.
    await expect(redeemCode(code, verifier)).rejects.toThrow('bad_code');
    const second = await approveRecorder(user.id, 'Chrome', challenge);
    const both = await Promise.allSettled([
      redeemCode(second, verifier),
      redeemCode(second, verifier),
    ]);
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('refuses an old code, and stores no token or code in the clear', async () => {
    const { user, token } = await connected();
    const code = await approveRecorder(user.id, 'Chrome', challenge);
    await db.recordingGrant.updateMany({ data: { expiresAt: new Date(0) } });
    await expect(redeemCode(code, verifier)).rejects.toThrow('bad_code');
    expect(JSON.stringify(await db.recordingDevice.findMany())).not.toContain(token);
  });

  it('stops working once disconnected, and only its owner can do that', async () => {
    const { user, token, device } = await connected();
    const other = await makeUser('Eve');
    await expect(revokeRecorder(other.id, device.id)).rejects.toThrow('not_found');
    await revokeRecorder(user.id, device.id);
    expect(await deviceForToken(token)).toBeNull();
  });
});

describe('recordings', () => {
  it('becomes a draft in order, once, however often things are sent', async () => {
    const { actor, workspace } = await connected();
    const id = randomUUID();
    const input = { id, workspaceId: workspace.id, title: 'Tour' };
    await startRecording(actor, input);
    const steps = [
      step(0),
      step(1),
      step(4, { action: 'manual', click: null, box: null, caption: '' }),
    ];
    const png = await makePng();
    for (const s of [steps[2]!, steps[0]!, steps[0]!, steps[1]!])
      await addRecordedStep(actor, id, s, png);
    expect((await startRecording(actor, input)).received.sort()).toEqual(
      steps.map((s) => s.id).sort(),
    );
    await expect(finishRecording(actor, id, 4)).rejects.toThrow('steps_missing');
    const [a, b] = await Promise.all([
      finishRecording(actor, id, 3),
      finishRecording(actor, id, 3),
    ]);
    expect(a.demoId).toBe(b.demoId);
    expect(await db.demo.count()).toBe(1);
    const doc = await db.collabDocument.findFirstOrThrow({ where: { demoId: a.demoId } });
    const demo = readDemo(docFromUpdate(new Uint8Array(doc.state)));
    expect(demo.title).toBe('Tour');
    expect(demo.steps.map((s) => s.caption)).toEqual(['Click Button 0.', 'Click Button 1.', '']);
    expect(demo.steps[0]!.hotspot).toMatchObject({ x: 15, y: 28, w: 10, h: 4 });
    expect(demo.steps[2]!.hotspot).toBeNull();
    await expect(addRecordedStep(actor, id, step(9), png)).rejects.toThrow('finished');
  });

  it('is closed to other people, other workspaces, viewers and former members', async () => {
    const mine = await connected('Rae');
    const theirs = await connected('Eve');
    const id = randomUUID();
    await expect(
      startRecording(theirs.actor, { id, workspaceId: mine.workspace.id, title: '' }),
    ).rejects.toThrow('not_found');
    await startRecording(mine.actor, { id, workspaceId: mine.workspace.id, title: '' });
    // Knowing the id of someone's recording gives nothing.
    await expect(
      startRecording(theirs.actor, { id, workspaceId: theirs.workspace.id, title: '' }),
    ).rejects.toThrow('not_found');
    const png = await makePng();
    await expect(addRecordedStep(theirs.actor, id, step(0), png)).rejects.toThrow('not_found');

    await db.member.updateMany({ where: { userId: mine.user.id }, data: { role: 'viewer' } });
    expect(await recorderWorkspaces(mine.user.id)).toEqual([]);
    await expect(addRecordedStep(mine.actor, id, step(0), png)).rejects.toThrow('forbidden');
    await db.member.deleteMany({ where: { userId: mine.user.id } });
    await expect(finishRecording(mine.actor, id, 1)).rejects.toThrow('not_found');
  });

  it('keeps pictures while uploading, and drops recordings nobody finished', async () => {
    const { actor, workspace } = await connected();
    const id = randomUUID();
    await startRecording(actor, { id, workspaceId: workspace.id, title: '' });
    await addRecordedStep(actor, id, step(0), await makePng());
    const days = (n: number) => new Date(Date.now() + n * 86_400_000);
    await runFileCleanup(days(0));
    await runFileCleanup(days(3));
    expect(await db.asset.count()).toBe(1);
    await runFileCleanup(days(8));
    await runFileCleanup(days(10));
    expect(await db.asset.count()).toBe(0);
    expect(await db.recording.count()).toBe(0);
  });
});
