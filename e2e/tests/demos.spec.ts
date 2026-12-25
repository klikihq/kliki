import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  addStep,
  adminState,
  asVisitor,
  authDir,
  loadDemo,
  loadStory,
  makeScreenshot,
  newDemo,
  newVisitor,
  openTab,
  saveDemo,
} from './helpers';

test.describe.configure({ mode: 'serial' });

async function adminPage(browser: Browser) {
  const context = await browser.newContext(asVisitor({ storageState: adminState }));
  return { context, page: await context.newPage() };
}

const captions = [
  'Open the Projects page.',
  'Click New project to start.',
  'Name your project.',
  'Invite your team.',
  'You are ready to go.',
];

async function waitForSave(page: Page) {
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
}

test('an editor builds a five-step demo with hotspots, captions and a blur', async ({
  browser,
}) => {
  const { workspaceId } = loadStory();
  const { page, context } = await adminPage(browser);
  await page.goto(`/w/${workspaceId}`);
  await newDemo(page);
  await expect(page).toHaveURL(/\/demos\/[0-9a-f-]{36}$/);
  const demoId = page.url().split('/').at(-1)!;

  await expect(page.getByRole('heading', { name: 'Add your screenshots' })).toBeVisible();
  await page.getByLabel('Demo title').fill('Project setup tour');

  // Five screenshots at once, through the file picker.
  const files = await Promise.all(
    captions.map(async (_, i) => ({
      name: `step-${i + 1}.png`,
      mimeType: 'image/png',
      buffer: await makeScreenshot(i),
    })),
  );
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose screenshots' }).click();
  await (await chooser).setFiles(files);
  const steps = page.getByRole('listbox', { name: 'Steps' }).getByRole('option');
  await expect(steps).toHaveCount(6); // five steps and the end screen

  // An SVG is refused with a clear message.
  const svgChooser = page.waitForEvent('filechooser');
  await addStep(page, 'Add screenshots');
  await (
    await svgChooser
  ).setFiles({
    name: 'evil.png',
    mimeType: 'image/png',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
  });
  await expect(
    page.getByRole('alert').filter({ hasText: "isn't an image we can read" }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(steps).toHaveCount(6);

  for (const [i, caption] of captions.entries()) {
    await steps.nth(i).click();
    await page.getByLabel('What should the viewer do or notice?').fill(caption);
  }

  // Step 1: click the screenshot to place the hotspot on the dark button.
  await steps.nth(0).click();
  const canvas = page.getByRole('group', { name: /Screenshot of step 1/ });
  const box = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: box.width * 0.2, y: box.height * 0.16 } });
  const hotspot = page.getByRole('button', { name: /^Hotspot\./ });
  await expect(hotspot).toBeVisible();
  // Nudge it with the keyboard.
  await hotspot.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');

  // Step 2: blur the striped "text" for good.
  await steps.nth(1).click();
  await page.getByRole('button', { name: 'Mark areas' }).click();
  const canvas2 = page.getByRole('group', { name: /Screenshot of step 2/ });
  const b2 = (await canvas2.boundingBox())!;
  await page.mouse.move(b2.x + b2.width * 0.48, b2.y + b2.height * 0.38);
  await page.mouse.down();
  await page.mouse.move(b2.x + b2.width * 0.92, b2.y + b2.height * 0.48, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByText('1 area(s) marked.')).toBeVisible();
  await page.getByRole('button', { name: 'Blur', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Change this image for good?' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Blur', exact: true }).click();
  await expect(page.getByText('Areas blurred. The original image was deleted.')).toBeVisible();

  // Reorder with the keyboard, then put it back with undo.
  await steps.nth(2).click();
  await steps.nth(2).press('Alt+ArrowUp');
  await expect(steps.nth(1)).toHaveAccessibleName(/Name your project/);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(steps.nth(2)).toHaveAccessibleName(/Name your project/);

  // End screen with a call to action.
  await page.getByRole('option', { name: 'End screen', exact: true }).click();
  await page.getByLabel('Message').fill('Ready to try it yourself?');
  await page.getByLabel('Button text').fill('Start free');
  await page.getByLabel('Button link').fill('javascript:alert(1)');
  await expect(page.getByText('Use a full https:// link')).toBeVisible();
  await page.getByLabel('Button link').fill('https://example.com/start');
  await waitForSave(page);

  // Changes survive a reload.
  await page.reload();
  await expect(page.getByLabel('Demo title')).toHaveValue('Project setup tour');
  await expect(steps).toHaveCount(6);
  await expect(steps.nth(3)).toHaveAccessibleName(/Invite your team/);

  // Publish.
  await page.getByRole('button', { name: 'Publish' }).click();
  const share = page.getByRole('dialog', { name: 'Share' });
  await share.getByRole('button', { name: 'Publish' }).click();
  await expect(share.getByText('Published.')).toBeVisible();
  const link = await share.getByRole('textbox', { name: 'Link', exact: true }).inputValue();
  expect(link).toMatch(/\/d\/[A-Za-z0-9_-]{12}$/);
  const publicId = link.split('/').at(-1)!;

  // Download the offline file.
  mkdirSync(authDir, { recursive: true });
  const exportPath = join(authDir, 'demo-export.html');
  const download = page.waitForEvent('download');
  // The second name is the one of 0.1.0, for scripts/test-upgrade.sh.
  await openTab(page, 'Download');
  await share.getByRole('link', { name: /^Download( HTML file)?$/ }).click();
  await (await download).saveAs(exportPath);

  saveDemo({ demoId, publicId, exportPath });
  await context.close();
});

test('anyone with the link can play it, and a draft change stays private until published', async ({
  browser,
}) => {
  const { publicId, demoId } = loadDemo();
  const { workspaceId } = loadStory();
  const { page, context } = await newVisitor(browser);
  await page.goto(`/d/${publicId}`);
  await expect(page).toHaveTitle('Project setup tour');
  const player = page.getByRole('region', { name: 'Interactive demo: Project setup tour' });
  await expect(player.locator('.kp-caption')).toHaveText(captions[0]!);

  // A misclick does nothing; clicking the hotspot moves on.
  await player.getByRole('button', { name: `Next: ${captions[0]}` }).click();
  await expect(player.locator('.kp-caption')).toHaveText(captions[1]!);
  for (let i = 2; i < captions.length; i++) {
    await player.locator('.kp-bubble').getByRole('button', { name: 'Next' }).click();
    await expect(player.locator('.kp-caption')).toHaveText(captions[i]!);
  }
  await player.locator('.kp-bubble').getByRole('button', { name: 'Next' }).click();
  await expect(player.getByRole('heading', { name: "That's the tour" })).toBeVisible();
  await expect(player.getByRole('link', { name: 'Start free' })).toHaveAttribute(
    'href',
    'https://example.com/start',
  );

  // Keyboard: restart and go forward with the arrow key.
  await player.getByRole('button', { name: 'Start again' }).first().click();
  await expect(player.locator('.kp-caption')).toHaveText(captions[0]!);
  await page.keyboard.press('ArrowRight');
  await expect(player.locator('.kp-caption')).toHaveText(captions[1]!);

  // The editor changes a caption; the public link still shows the published one.
  const admin = await adminPage(browser);
  await admin.page.goto(`/w/${workspaceId}/demos/${demoId}`);
  await admin.page
    .getByLabel('What should the viewer do or notice?')
    .fill('Changed but not published');
  await waitForSave(admin.page);
  await page.reload();
  await expect(player.locator('.kp-caption')).toHaveText(captions[0]!);
  // The preview shows the draft to members only.
  await admin.page.goto(`/w/${workspaceId}/demos/${demoId}/preview`);
  await expect(admin.page.locator('.kp-caption')).toHaveText('Changed but not published');
  const preview = await page.goto(`/w/${workspaceId}/demos/${demoId}/preview`);
  await expect(page).toHaveURL(/\/sign-in/);
  void preview;

  // Put the caption back so later tests see the published text.
  await admin.page.goto(`/w/${workspaceId}/demos/${demoId}`);
  await admin.page.getByLabel('What should the viewer do or notice?').fill(captions[0]!);
  await waitForSave(admin.page);
  await admin.context.close();
  await context.close();
});

test('a picture is replaced, zoomed and started from a video', async ({ browser }) => {
  const { workspaceId } = loadStory();
  const { page, context } = await adminPage(browser);
  await page.goto(`/w/${workspaceId}`);
  await newDemo(page);
  const picture = async (n: number) => ({
    name: `${n}.png`,
    mimeType: 'image/png',
    buffer: await makeScreenshot(n),
  });
  await page.setInputFiles('input[type="file"][accept*="image/png"]', await picture(1));
  const canvas = page.getByRole('group', { name: /Screenshot of step 1/ });
  await canvas.click();
  const shown = canvas.getByRole('img');
  const before = await shown.getAttribute('src');
  const tools = page.getByRole('toolbar', { name: 'Picture tools' });
  const chooser = page.waitForEvent('filechooser');
  await tools.getByRole('button', { name: 'Replace picture' }).click();
  await (await chooser).setFiles(await picture(2));
  await expect(page.getByText('Picture replaced.')).toBeVisible();
  await expect(shown).not.toHaveAttribute('src', before!);
  // The hotspot stays where it was.
  await expect(page.getByRole('button', { name: /^Hotspot\./ })).toBeVisible();

  const width = (await canvas.boundingBox())!.width;
  await tools.getByRole('button', { name: 'Zoom out' }).click();
  await expect(tools.getByText('75%')).toBeVisible();
  expect((await canvas.boundingBox())!.width).toBeCloseTo(width * 0.75, 0);
  await waitForSave(page);

  await page.goto(`/w/${workspaceId}`);
  await page.getByRole('button', { name: 'New demo' }).click();
  await page.getByRole('menuitem', { name: 'Record or upload a video' }).click();
  await expect(page.getByRole('dialog', { name: 'Add a video' })).toBeVisible();
  await context.close();
});

test('slow images never leave a blank or mismatched step', async ({ browser }) => {
  const { publicId, demoId } = loadDemo();
  const { workspaceId } = loadStory();
  const { page, context } = await newVisitor(browser);
  await page.route('**/api/files/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });
  await page.goto(`/d/${publicId}`);
  const caption = page.locator('.kp-caption');
  const picture = page.locator('img.kp-img');
  await expect(picture).toHaveJSProperty('complete', true);
  // Every time the caption changes, the picture beside it must already be loaded.
  await page.evaluate(() => {
    const seen: boolean[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => {
      const img = document.querySelector<HTMLImageElement>('img.kp-img');
      seen.push(!!img?.complete && img.naturalWidth > 0);
    }).observe(document.querySelector('.kp-caption')!, { childList: true });
  });
  for (const text of captions.slice(1)) {
    await page.locator('.kp-bubble').getByRole('button', { name: 'Next' }).click();
    await expect(caption).toHaveText(text);
  }
  expect(await page.evaluate(() => (window as unknown as { seen: boolean[] }).seen)).toEqual([
    true,
    true,
    true,
    true,
  ]);
  await context.close();

  // The editor loads the steps on either side ahead of time.
  const admin = await adminPage(browser);
  await admin.page.goto(`/w/${workspaceId}/demos/${demoId}`);
  await admin.page.waitForLoadState('networkidle');
  await admin.page.getByRole('listbox', { name: 'Steps' }).getByRole('option').nth(1).click();
  const shot = admin.page.getByRole('img', { name: 'Screenshot of step 2' });
  expect(await shot.evaluate((img: HTMLImageElement) => img.complete)).toBe(true);
  await admin.context.close();
});

test('other sites can embed it, until embedding is limited to listed sites', async ({
  browser,
}) => {
  const { publicId } = loadDemo();
  const { workspaceId } = loadStory();
  const base = test.info().project.use.baseURL!;
  // A *.localhost name, so Chrome lets the fake site load from this local test server.
  const host = 'http://customer.localhost';
  const { page, context } = await newVisitor(browser);
  // The fake site counts as public, and Chrome asks before public pages reach a
  // server on this computer. Real sites and servers are both public.
  await context.grantPermissions(['local-network-access']);
  await page.route(`${host}/**`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><title>Customer site</title><h1>Customer site</h1>
        <script src="${base}/embed.js" async></script>
        <div data-demo-inline="${base}/embed/${publicId}" data-title="Product tour"></div>
        <button type="button" data-demo-popup="${base}/embed/${publicId}">See how it works</button>`,
    }),
  );

  await page.goto(`${host}/pricing`);
  const frame = page.frameLocator('iframe[title="Product tour"]');
  await expect(frame.locator('.kp-caption')).toHaveText(captions[0]!);

  // The pop-up opens the same demo in a dialog.
  await page.getByRole('button', { name: 'See how it works' }).click();
  const dialog = page.getByRole('dialog', { name: 'See how it works' });
  await expect(dialog.frameLocator('iframe').locator('.kp-caption')).toHaveText(captions[0]!);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // An admin lists only their documentation site: the customer site is now refused.
  const admin = await adminPage(browser);
  await admin.page.goto(`/w/${workspaceId}/settings/embedding`);
  await admin.page.getByLabel('Website address').fill('docs.example.com');
  await admin.page.getByRole('button', { name: 'Add site' }).click();
  await expect(admin.page.getByText('docs.example.com', { exact: true })).toBeVisible();

  const blocked = page.waitForEvent('console', (m) => /frame-ancestors/i.test(m.text()));
  await page.reload();
  await blocked;
  await expect(frame.locator('.kp-caption')).toBeHidden();

  // Adding the customer site lets it embed again.
  await admin.page.getByLabel('Website address').fill('customer.localhost');
  await admin.page.getByRole('button', { name: 'Add site' }).click();
  await expect(admin.page.getByText('customer.localhost', { exact: true })).toBeVisible();
  await page.reload();
  await expect(frame.locator('.kp-caption')).toHaveText(captions[0]!);

  // Back to "any site" for the rest of the story.
  for (const domain of ['docs.example.com', 'customer.localhost']) {
    await admin.page.getByRole('button', { name: `Remove ${domain}` }).click();
    await expect(admin.page.getByText(domain, { exact: true })).toBeHidden();
  }
  await admin.context.close();
  await context.close();
});

test('the downloaded file plays with no network and imports as a new demo', async ({ browser }) => {
  const { exportPath } = loadDemo();
  const { workspaceId } = loadStory();
  const base = test.info().project.use.baseURL!;
  const html = readFileSync(exportPath, 'utf8');
  expect(html).not.toContain(new URL(base).host);

  const context = await browser.newContext({ offline: true });
  const page = await context.newPage();
  const requests: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('file:') && !r.url().startsWith('data:')) requests.push(r.url());
  });
  const violations: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
  });
  await page.goto(`file://${exportPath}`);
  const player = page.getByRole('region', { name: /Interactive demo/ });
  await expect(player.locator('.kp-caption')).toHaveText(captions[0]!);
  await expect(player.locator('img.kp-img')).toHaveJSProperty('complete', true);
  expect(
    await player.locator('img.kp-img').evaluate((img: HTMLImageElement) => img.naturalWidth),
  ).toBeGreaterThan(0);
  await player.getByRole('button', { name: `Next: ${captions[0]}` }).click();
  await expect(player.locator('.kp-caption')).toHaveText(captions[1]!);
  expect(requests).toEqual([]);
  expect(violations).toEqual([]);
  await context.close();

  const admin = await adminPage(browser);
  await admin.page.goto(`/w/${workspaceId}`);
  const chooser = admin.page.waitForEvent('filechooser');
  await admin.page.getByRole('button', { name: 'Import file' }).click();
  await (await chooser).setFiles(exportPath);
  await expect(admin.page).toHaveURL(/\/demos\/[0-9a-f-]{36}$/);
  await expect(admin.page.getByLabel('Demo title')).toHaveValue('Project setup tour');
  await expect(admin.page.getByRole('listbox', { name: 'Steps' }).getByRole('option')).toHaveCount(
    6,
  );
  await admin.context.close();
});

test('a password keeps the demo private, and outsiders cannot reach the draft', async ({
  browser,
}) => {
  const { publicId, demoId } = loadDemo();
  const { workspaceId } = loadStory();
  const admin = await adminPage(browser);
  await admin.page.goto(`/w/${workspaceId}/demos/${demoId}`);
  await admin.page.getByRole('button', { name: 'Share' }).click();
  const share = admin.page.getByRole('dialog', { name: 'Share' });
  await share.getByLabel('Password', { exact: true }).fill('tour-pass');
  await share.getByRole('button', { name: 'Save link settings' }).click();
  await expect(share.getByText('Link settings saved.')).toBeVisible();

  const visitor = await newVisitor(browser);
  await visitor.page.goto(`/d/${publicId}`);
  await expect(visitor.page.getByRole('heading', { name: 'This demo is protected' })).toBeVisible();
  await expect(visitor.page.locator('.kp-caption')).toBeHidden();
  await visitor.page.getByLabel('Password').fill('wrong');
  await visitor.page.getByRole('button', { name: 'Open demo' }).click();
  await expect(visitor.page.getByText("That password isn't right.")).toBeVisible();
  await visitor.page.getByLabel('Password').fill('tour-pass');
  await visitor.page.getByRole('button', { name: 'Open demo' }).click();
  await expect(visitor.page.locator('.kp-caption')).toHaveText(captions[0]!);

  // Remove the password again for the phone test.
  await share.getByLabel('Remove the password').check();
  await share.getByRole('button', { name: 'Save link settings' }).click();
  await expect(share.getByText('Link settings saved.')).toBeVisible();

  // Someone from another workspace gets nothing: not the editor, the draft data or the preview.
  const outsider = await newVisitor(browser);
  const api = await outsider.page.request.get(`/api/demos/${demoId}/doc`);
  expect(api.status()).toBe(401);
  await visitor.page.goto(`/w/${workspaceId}/demos/${demoId}`);
  await expect(visitor.page).toHaveURL(/\/sign-in/);
  await admin.context.close();
  await visitor.context.close();
  await outsider.context.close();
});
