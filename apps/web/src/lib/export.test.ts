import {
  addSteps,
  docFromUpdate,
  setEndButton,
  setHotspot,
  titleText,
  updateText,
  Y,
} from '@kliki/doc';
import { db } from '@kliki/db';
import { DemoFileError, extractDemoFileJson, jsonForScript } from '@kliki/schema';
import { beforeEach, describe, expect, it } from 'vitest';
import { GET as getFile } from '@/app/api/files/[...key]/route';
import { GET as getPreview } from '@/app/w/[workspaceId]/(editor)/demos/[demoId]/preview/route';
import { getEnv } from '@/env';
import { makeUser, resetDatabase } from '../../test/db';
import { makePng, setupTempStorage } from '../../test/files';
import { createImageAsset } from './assets';
import {
  applyDocUpdate,
  createDemo,
  getDraft,
  publishDemo,
  readDocState,
  updateSharing,
} from './demos';
import { exportDemo, importDemo } from './export';
import { servePublicDemo } from './public-demo';
import { addEmbedDomain, frameAncestors } from './theme';
import { createWorkspace, WorkspaceError } from './workspaces';

setupTempStorage();
beforeEach(resetDatabase);

async function fiveStepDemo() {
  const owner = await makeUser('Owner');
  const workspace = await createWorkspace(owner.id, 'Team');
  const demo = await createDemo(owner.id, workspace.id);
  const images = [];
  for (let i = 0; i < 5; i++)
    images.push(
      await createImageAsset(
        owner.id,
        workspace.id,
        await makePng(640, 400, { r: 40 * i, g: 90, b: 200 }),
      ),
    );
  const doc = docFromUpdate(await readDocState(owner.id, demo.id));
  const before = Y.encodeStateVector(doc);
  updateText(titleText(doc), 'Tour </script><script>alert(1)</script>');
  const ids = addSteps(
    doc,
    images.map((image, i) => ({ assetId: image.id, caption: `Step ${i + 1} <b>bold</b>` })),
  );
  setHotspot(doc, ids[0]!, { x: 10, y: 20, w: 15, h: 10, style: 'ring', side: 'bottom' });
  setEndButton(doc, { text: 'Start', url: 'https://example.com/start' });
  await applyDocUpdate(owner.id, demo.id, Y.encodeStateAsUpdate(doc, before), null);
  return { owner, workspace, demo };
}

describe('standalone export', () => {
  it('makes one file that needs no server and imports back', async () => {
    const { owner, workspace, demo } = await fiveStepDemo();
    const { html } = await exportDemo(owner.id, demo.id);

    // Nothing points back at this server or anywhere else.
    expect(html).not.toContain(getEnv().APP_URL);
    expect(html).not.toMatch(/(src|href)="https?:/);
    expect(html).not.toContain('/api/files/');
    expect(html).toMatch(
      /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:;/,
    );
    // User text can't break out of the data block.
    expect(html).not.toContain('</script><script>alert(1)');
    expect(html).toContain('&lt;/script&gt;'); // in <title>

    const imported = await importDemo(owner.id, workspace.id, html);
    expect(imported.id).not.toBe(demo.id);
    const original = (await getDraft(owner.id, demo.id)).content;
    const copy = (await getDraft(owner.id, imported.id)).content;
    expect(copy.title).toBe(original.title);
    expect(copy.end).toEqual(original.end);
    expect(copy.steps.map((s) => [s.caption, s.hotspot])).toEqual(
      original.steps.map((s) => [s.caption, s.hotspot]),
    );
    // Images were stored again as new files.
    const originalIds = new Set(original.steps.map((s) => s.assetId));
    expect(copy.steps.some((s) => originalIds.has(s.assetId))).toBe(false);
    expect(await db.asset.count({ where: { workspaceId: workspace.id } })).toBe(10);
  });

  it('refuses files that are not demos, are damaged, or hide another file type', async () => {
    const { owner, workspace, demo } = await fiveStepDemo();
    const fails = (html: string, code: string) =>
      expect(importDemo(owner.id, workspace.id, html)).rejects.toSatisfy(
        (e) => e instanceof DemoFileError && e.code === code,
      );
    await fails('<html><body>hello</body></html>', 'not_a_demo');
    await fails('<script type="application/json" id="demo-file">{not json</script>', 'invalid');

    const { html } = await exportDemo(owner.id, demo.id);
    const data = extractDemoFileJson(html) as {
      version: number;
      images: Record<string, { data: string; type: string }>;
    };
    await fails(
      `<script type="application/json" id="demo-file">${jsonForScript({ ...data, version: 99 })}</script>`,
      'too_new',
    );

    const [firstId] = Object.keys(data.images);
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>',
    ).toString('base64');
    data.images[firstId!] = { ...data.images[firstId!]!, data: svg };
    await expect(
      importDemo(
        owner.id,
        workspace.id,
        `<script type="application/json" id="demo-file">${jsonForScript(data)}</script>`,
      ),
    ).rejects.toThrow();
  });

  it('only exports for members and imports for editors', async () => {
    const { owner, workspace, demo } = await fiveStepDemo();
    const outsider = await makeUser('Outsider');
    await createWorkspace(outsider.id, 'Theirs');
    await expect(exportDemo(outsider.id, demo.id)).rejects.toSatisfy(
      (e) => e instanceof WorkspaceError && e.code === 'not_found',
    );
    const { html } = await exportDemo(owner.id, demo.id);
    await expect(importDemo(outsider.id, workspace.id, html)).rejects.toSatisfy(
      (e) => e instanceof WorkspaceError,
    );
    const audit = await db.auditLog.count({
      where: { action: 'demo.export', workspaceId: workspace.id },
    });
    expect(audit).toBe(1);
  });
});

describe('public pages', () => {
  const page = (publicId: string, mode: 'page' | 'embed', init?: RequestInit) =>
    servePublicDemo(
      new Request(`${getEnv().APP_URL}/${mode === 'page' ? 'd' : 'embed'}/${publicId}`, init),
      publicId,
      mode,
    );

  it('shows the live version with a strict policy and escaped text', async () => {
    const { owner, demo } = await fiveStepDemo();
    expect((await page(demo.publicId, 'page')).status).toBe(404);
    await publishDemo(owner.id, demo.id);

    const response = await page(demo.publicId, 'page');
    expect(response.status).toBe(200);
    const csp = response.headers.get('content-security-policy')!;
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe-inline');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    const html = await response.text();
    expect(html).toContain('noindex'); // unlisted by default
    expect(html).not.toContain('<script>alert(1)');
    expect(html).not.toContain('<b>bold</b>');
    expect(html).toContain('/og"');
  });

  it('limits embedding to the listed sites', async () => {
    const { owner, workspace, demo } = await fiveStepDemo();
    await publishDemo(owner.id, demo.id);
    let csp = (await page(demo.publicId, 'embed')).headers.get('content-security-policy')!;
    expect(csp).toContain(`frame-ancestors ${frameAncestors([])}`);
    await addEmbedDomain(owner.id, workspace.id, 'https://Docs.Example.com/path');
    csp = (await page(demo.publicId, 'embed')).headers.get('content-security-policy')!;
    expect(csp).toContain("frame-ancestors 'self' docs.example.com");
    expect(csp).not.toContain('frame-ancestors *');
  });

  it('asks for the password and lets the right one in', async () => {
    const { owner, demo } = await fiveStepDemo();
    await publishDemo(owner.id, demo.id);
    await updateSharing(owner.id, {
      demoId: demo.id,
      visibility: 'public',
      password: 'letmein',
      removePassword: false,
      expiresAt: '',
    });

    const locked = await page(demo.publicId, 'page');
    expect(locked.status).toBe(401);
    const lockedHtml = await locked.text();
    expect(lockedHtml).toContain('type="password"');
    expect(lockedHtml).not.toContain('Step 1');
    expect(lockedHtml).not.toContain('/og"');

    const origin = new URL(getEnv().APP_URL).origin;
    const post = (password: string) =>
      page(demo.publicId, 'page', {
        method: 'POST',
        headers: {
          origin,
          'content-type': 'application/x-www-form-urlencoded',
          'x-client-ip': '203.0.113.9',
        },
        body: new URLSearchParams({ password }).toString(),
      });
    expect((await post('nope')).status).toBe(401);
    // Guessing from many addresses stops too, and the right password then has to wait.
    const counted = await db.rateLimit.findMany();
    expect(counted).toHaveLength(2);
    for (const { id } of counted) {
      await db.rateLimit.update({ where: { id }, data: { count: 500 } });
      expect((await post('letmein')).status).toBe(429);
      await db.rateLimit.update({ where: { id }, data: { count: 1 } });
    }
    const ok = await post('letmein');
    expect(ok.status).toBe(200);
    const cookie = ok.headers.get('set-cookie')!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(await ok.text()).toContain('Step 1');

    const again = await page(demo.publicId, 'page', { headers: { cookie: cookie.split(';')[0]! } });
    expect(again.status).toBe(200);

    // A new password locks out everyone who used the old one.
    await updateSharing(owner.id, {
      demoId: demo.id,
      visibility: 'public',
      password: 'newpass',
      removePassword: false,
      expiresAt: '',
    });
    expect(
      (await page(demo.publicId, 'page', { headers: { cookie: cookie.split(';')[0]! } })).status,
    ).toBe(401);

    // Cross-site form posts are refused.
    const crossSite = await page(demo.publicId, 'page', {
      method: 'POST',
      headers: {
        origin: 'https://evil.example',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: 'password=newpass',
    });
    expect(crossSite.status).toBe(403);
  });

  it('serves stored files only through valid signed links', async () => {
    const { owner, demo } = await fiveStepDemo();
    const { content } = await getDraft(owner.id, demo.id);
    const asset = await db.asset.findUniqueOrThrow({ where: { id: content.steps[0]!.assetId! } });
    const { getStorage } = await import('./storage');
    const url = new URL(await getStorage().signedUrl(asset.key, { expiresInSeconds: 60 }));
    const key = url.pathname.replace('/api/files/', '').split('/');
    const call = (search: string, parts = key) =>
      getFile(new Request(`${url.origin}${url.pathname}${search}`), {
        params: Promise.resolve({ key: parts }),
      });

    const ok = await call(url.search);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('x-content-type-options')).toBe('nosniff');
    expect(ok.headers.get('content-type')).toMatch(/^image\//);
    expect((await call(url.search.replace(/signature=[^&]+/, 'signature=forged'))).status).toBe(
      404,
    );
    expect((await call(url.search, ['..', '..', 'etc', 'passwd'])).status).toBe(404);
    expect((await call('')).status).toBe(404);
  });

  it('sends signed-out visitors of a preview to the public sign-in address', async () => {
    // As behind Docker or a proxy: the request arrives on an internal address.
    const path =
      '/w/11111111-1111-4111-8111-111111111111/demos/22222222-2222-4222-8222-222222222222/preview';
    const response = await getPreview(new Request(`http://internal-host:3000${path}`), {
      params: Promise.resolve({
        workspaceId: '11111111-1111-4111-8111-111111111111',
        demoId: '22222222-2222-4222-8222-222222222222',
      }),
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      `${new URL(getEnv().APP_URL).origin}/sign-in?next=${encodeURIComponent(path)}`,
    );
  });
});
