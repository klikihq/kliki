import { randomUUID } from 'node:crypto';
import { db } from '@kliki/db';
import type * as EnvModule from '@/env';
import { DemoContent, emptyContent } from '@kliki/schema';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUser, resetDatabase } from '../../test/db';
import { makePng, setupTempStorage } from '../../test/files';
import { createImageAsset } from './assets';
import { createDemoFromContent, publishDemo, updateSharing } from './demos';
import { createShareLink } from './links';
import { servePublicDemo } from './public-demo';
import { createWorkspace } from './workspaces';

const mails: { to: string; text: string }[] = [];
vi.mock('./mail', () => ({
  sendMail: (to: string, _subject: string, text: string) => {
    mails.push({ to, text });
    return Promise.resolve();
  },
}));
vi.mock('@/env', async (load) => {
  const real = await load<typeof EnvModule>();
  return { ...real, features: { ...real.features, email: () => true } };
});

setupTempStorage();
beforeEach(async () => {
  await resetDatabase();
  mails.length = 0;
});

const app = process.env['APP_URL'] ?? 'http://localhost:3000';
const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0.0.0 Safari/537.36';

async function setup() {
  const owner = await makeUser('Owner');
  const workspace = await createWorkspace(owner.id, 'Team');
  const image = await createImageAsset(owner.id, workspace.id, await makePng());
  const demo = await createDemoFromContent(
    owner.id,
    workspace.id,
    DemoContent.parse({
      ...emptyContent('Secret tour'),
      steps: [
        {
          id: randomUUID(),
          kind: 'image',
          assetId: image.id,
          caption: 'Hi {{first_name}}',
          hotspot: null,
          buttonText: null,
        },
      ],
      variables: [{ name: 'first_name', fallback: 'there' }],
    }),
  );
  await publishDemo(owner.id, demo.id);
  const open = async (
    o: { form?: Record<string, string>; cookie?: string; via?: string; ua?: string } = {},
  ) => {
    const response = await servePublicDemo(
      new Request(`${app}/d/${demo.publicId}${o.via ? `?via=${o.via}` : ''}`, {
        headers: {
          'user-agent': o.ua ?? CHROME,
          ...(o.cookie ? { cookie: o.cookie } : {}),
          ...(o.form ? { origin: new URL(app).origin } : {}),
        },
        ...(o.form ? { method: 'POST', body: new URLSearchParams(o.form) } : {}),
      }),
      demo.publicId,
      'page',
    );
    const html = await response.text();
    const cookie = response.headers
      .getSetCookie()
      .map((c) => c.split(';')[0]!)
      .join('; ');
    return {
      status: response.status,
      html,
      cookie,
      csp: response.headers.get('content-security-policy')!,
    };
  };
  return { owner, demo, open };
}

describe('published pages', () => {
  it('report visits only when they count, and may contact the server only then', async () => {
    const { owner, demo, open } = await setup();
    const page = await open();
    expect(page.html).toContain('"track"');
    expect(page.csp).toContain("connect-src 'self'");
    const bot = await open({ ua: 'Googlebot/2.1' });
    expect(bot.html).not.toContain('"track"');
    expect(bot.csp).not.toContain('connect-src');

    const link = await createShareLink(owner.id, {
      demoId: demo.id,
      name: 'Private note about Maya',
      values: { first_name: '</script><b>Maya' },
    });
    const personal = await open({ via: link.code });
    expect(personal.html).toContain('\\u003c/script\\u003e\\u003cb\\u003eMaya');
    expect(personal.html).not.toContain('</script><b>');
    expect(personal.html).not.toContain('Private note');
    expect((await open({ via: 'unknown-code' })).html).toContain('"first_name":"there"');
  });

  it('opens for approved addresses only, after a code sent to them', async () => {
    const { owner, demo, open } = await setup();
    const share = (allowedEmails: string[]) =>
      updateSharing(owner.id, {
        demoId: demo.id,
        visibility: 'unlisted',
        password: '',
        removePassword: false,
        expiresAt: '',
        allowedEmails,
      });
    await share(['maya@acme.com', '@example.org']);
    const closed = await open();
    expect(closed.status).toBe(401);
    expect(closed.html).not.toContain('Secret tour');

    // Someone not on the list sees the very same page, and gets nothing.
    const stranger = await open({ form: { email: 'eve@evil.com' } });
    const maya = await open({ form: { email: 'Maya@Acme.com' } });
    expect(stranger.html.replaceAll('eve@evil.com', 'X')).toBe(
      maya.html.replaceAll('maya@acme.com', 'X'),
    );
    expect(mails.map((m) => m.to)).toEqual(['maya@acme.com']);
    const code = /\b\d{6}\b/.exec(mails[0]!.text)![0];

    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
    expect((await open({ form: { email: 'maya@acme.com', code: wrong } })).status).toBe(401);
    expect((await open({ form: { email: 'eve@evil.com', code } })).status).toBe(401);
    const opened = await open({ form: { email: 'maya@acme.com', code } });
    expect(opened.status).toBe(200);
    expect(opened.html).toContain('Secret tour');
    expect((await open({ cookie: opened.cookie })).status).toBe(200);
    expect((await open({ cookie: `${opened.cookie}x` })).status).toBe(401);

    // Off the list: locked out at once, even with the cookie.
    await share(['@example.org']);
    expect((await open({ cookie: opened.cookie })).status).toBe(401);
  });

  it('stops guessing at codes', async () => {
    const { owner, demo, open } = await setup();
    await db.demo.update({ where: { id: demo.id }, data: { allowedEmails: ['a@b.co'] } });
    await open({ form: { email: 'a@b.co' } });
    const code = /\b\d{6}\b/.exec(mails[0]!.text)![0];
    for (let i = 0; i < 10; i++) await open({ form: { email: 'a@b.co', code: 'nope' } });
    expect((await open({ form: { email: 'a@b.co', code } })).status).not.toBe(200);
    expect(owner.id).toBeTruthy();
    // No address of any visitor is stored for this.
    for (const row of await db.rateLimit.findMany()) expect(row.key).toMatch(/^app:[\w-]{43}$/);
  });
});
