import { expect, test, type Browser, type Page } from '@playwright/test';
import { adminState, asVisitor, loadStory, makeScreenshot, newVisitor } from './helpers';

test.describe.configure({ mode: 'serial' });
// A pretend microphone that plays a beep, and a browser that allows it.
test.use({
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
});

async function adminPage(browser: Browser) {
  const context = await browser.newContext(asVisitor({ storageState: adminState }));
  return { context, page: await context.newPage() };
}

async function noSidewaysScroll(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
}

const saved = (page: Page) =>
  expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();

let demoUrl = '';
let publicId = '';

test('an editor adds a chapter, choices, a recording and a comment', async ({ browser }) => {
  const { workspaceId } = loadStory();
  const { page, context } = await adminPage(browser);
  await page.goto(`/w/${workspaceId}`);
  await page.getByRole('button', { name: 'New demo' }).click();
  await expect(page).toHaveURL(/\/demos\/[0-9a-f-]{36}$/);
  demoUrl = page.url();
  await page.getByLabel('Demo title').fill('Choose your path');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose screenshots' }).click();
  await (
    await chooser
  ).setFiles(
    await Promise.all(
      [0, 1, 2].map(async (i) => ({
        name: `${i}.png`,
        mimeType: 'image/png',
        buffer: await makeScreenshot(i),
      })),
    ),
  );
  const steps = page.getByRole('listbox', { name: 'Steps' }).getByRole('option');
  await expect(steps).toHaveCount(4);
  const caption = page.getByLabel('What should the viewer do or notice?');
  for (const [i, text] of ['Where to?', 'For admins', 'For everyone'].entries()) {
    await steps.nth(i).click();
    await caption.fill(text);
  }

  // Two choices on step 1. The empty button is pointed out until it has a text.
  await steps.nth(0).click();
  await page.getByRole('button', { name: 'Add a choice' }).click();
  await expect(steps.nth(0)).toHaveAccessibleName(/needs attention/i);
  await page.getByLabel('Button text').fill('I am an admin');
  await page.getByRole('button', { name: 'Add a choice' }).click();
  const second = page.getByRole('group', { name: 'Choice 2' });
  await second.getByLabel('Button text').fill('I am new here');
  await second.getByLabel('Leads to').selectOption({ label: 'A step' });
  await second.getByLabel('Step', { exact: true }).selectOption({ label: '3. For everyone' });
  await expect(steps.nth(0)).not.toHaveAccessibleName(/needs attention/i);

  // Admins skip the step for everyone.
  await steps.nth(1).click();
  await page.getByLabel('The next button and the hotspot lead to').selectOption('end');

  // A comment for the team.
  await page.getByLabel('Add a comment').fill('Is this wording right?');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(page.getByText('Is this wording right?')).toBeVisible();
  await expect(steps.nth(1)).toHaveAccessibleName(/1 open comments/);

  // A chapter at the start.
  await steps.nth(0).click();
  await page.getByRole('button', { name: 'Add chapter' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Welcome');
  await expect(steps.nth(1)).toHaveAccessibleName(/Welcome/);
  await steps.nth(1).press('Alt+ArrowUp');
  await expect(steps.nth(0)).toHaveAccessibleName(/Welcome/);

  // Record a voiceover with the microphone.
  await steps.nth(1).click();
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  await expect(page.getByText('Recording: 1 s')).toBeVisible();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByLabel('Voiceover of this step')).toBeVisible();
  await saved(page);

  // Publishing asks for the words.
  await page.getByRole('button', { name: 'Publish' }).click();
  const share = page.getByRole('dialog', { name: 'Share' });
  await share.getByRole('button', { name: 'Publish' }).click();
  await expect(share.getByText('Write down what is said')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByLabel('What is said').fill('Pick the path that suits you.');
  await saved(page);
  await context.close();
});

test('the map shows every way and leads to what needs a look', async ({ browser }) => {
  const { page, context } = await adminPage(browser);
  await page.goto(demoUrl);
  const steps = page.getByRole('listbox', { name: 'Steps' }).getByRole('option');
  await expect(steps).toHaveCount(5);
  const openMap = async () => {
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Map' }).click();
    return page.getByRole('dialog', { name: 'Map' });
  };
  let map = await openMap();
  await expect(map.getByText('Every step can be reached')).toBeVisible();
  await expect(map.getByRole('button', { name: /I am an admin: Step 3/ })).toBeVisible();
  await page.keyboard.press('Escape');

  // Point the last step at itself: a loop without a way out.
  await steps.nth(3).click();
  const leads = page.getByLabel('The next button and the hotspot lead to');
  await leads.selectOption('step');
  await page.getByLabel('Step', { exact: true }).selectOption({ label: '4. For everyone' });
  map = await openMap();
  await expect(map.getByText('Step 4: from here viewers can never reach the end')).toBeVisible();
  await map.getByRole('button', { name: 'Go to step 4' }).click();
  await expect(map).toBeHidden();
  await leads.selectOption('');
  map = await openMap();
  await expect(map.getByText('Every step can be reached')).toBeVisible();
  await context.close();
});

test('translations sit side by side and show what is outdated', async ({ browser }) => {
  const { page, context } = await adminPage(browser);
  await page.goto(demoUrl);
  const steps = page.getByRole('listbox', { name: 'Steps' }).getByRole('option');
  const open = async () => {
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Translations' }).click();
    return page.getByRole('dialog', { name: 'Translations' });
  };
  let dialog = await open();
  await dialog.getByLabel('Add a language').selectOption({ label: 'Deutsch' });
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await dialog.getByLabel('Deutsch: Chapter title, Step 1').fill('Willkommen');
  await dialog.getByLabel('Deutsch: Caption, Step 2').fill('Wohin?');
  await dialog.getByLabel('Deutsch: Choice, Step 2').first().fill('Ich bin Admin');
  await dialog.getByLabel('Deutsch: Button, Buttons on every step').first().fill('Weiter');
  await expect(dialog.getByText(/^4 of \d+ up to date$/)).toBeVisible();
  await page.keyboard.press('Escape');

  await steps.nth(1).click();
  const caption = page.getByLabel('What should the viewer do or notice?');
  await caption.fill('Where do you want to go?');
  dialog = await open();
  await expect(dialog.getByText('Outdated: the original changed')).toBeVisible();
  await dialog.getByRole('button', { name: 'Still correct' }).click();
  await expect(dialog.getByText('Outdated: the original changed')).toBeHidden();
  await page.keyboard.press('Escape');
  await saved(page);

  await page.getByRole('button', { name: 'Publish' }).click();
  const share = page.getByRole('dialog', { name: 'Share' });
  await share.getByRole('button', { name: 'Publish' }).click();
  await expect(share.getByText('Published.')).toBeVisible();
  publicId = (await share.getByRole('textbox', { name: 'Link' }).inputValue()).split('/').at(-1)!;
  await context.close();
});

test('a viewer chooses, listens and reads in their own language', async ({ browser }) => {
  const { page, context } = await newVisitor(browser, {
    locale: 'de-DE',
    viewport: { width: 320, height: 640 },
    // Automated browsers aren't counted, so this one looks like a person's.
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36',
  });
  await context.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }),
  );
  const refused: string[] = [];
  page.on('console', (m) => m.type() === 'error' && refused.push(m.text()));
  await page.goto(`/d/${publicId}`);
  const player = page.getByRole('region', { name: /Interactive demo/ });
  await expect(player.getByRole('heading', { name: 'Willkommen' })).toBeVisible();
  await noSidewaysScroll(page);
  await player.getByRole('button', { name: 'Weiter' }).last().click();
  await expect(player.locator('.kp-caption')).toHaveText('Wohin?');
  await noSidewaysScroll(page);

  // Nothing plays until the viewer asks. Then the recording loads and its words appear.
  const sound = page.waitForResponse((r) => r.headers()['content-type'] === 'audio/wav');
  await player.getByRole('button', { name: 'Turn sound on' }).click();
  expect((await sound).ok()).toBe(true);
  await expect(player.getByText('Pick the path that suits you.')).toBeVisible();
  await expect(player.getByRole('button', { name: 'Turn sound off' })).toBeVisible();

  await player.getByLabel('Language').selectOption('en');
  await expect(player.locator('.kp-caption')).toHaveText('Where do you want to go?');
  await player.getByRole('button', { name: 'I am new here' }).click();
  await expect(player.locator('.kp-caption')).toHaveText('For everyone');
  await player.getByRole('button', { name: 'Back' }).first().click();
  await player.getByRole('button', { name: 'I am an admin' }).click();
  await expect(player.locator('.kp-caption')).toHaveText('For admins');
  await player.getByRole('button', { name: 'Chapters' }).click();
  await player.getByRole('button', { name: 'Welcome' }).click();
  await expect(player.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  expect(refused).toEqual([]);
  await page.waitForLoadState('networkidle');
  await context.close();

  // The owner sees what was chosen.
  const owner = await adminPage(browser);
  await expect(async () => {
    await owner.page.goto(`${demoUrl}/results`);
    await expect(
      owner.page.getByRole('row', { name: /I am new here/ }).getByText('1 (50%)'),
    ).toBeVisible({ timeout: 1000 });
  }).toPass();
  await owner.context.close();
});

test('a showcase is a page, and a hub inside another app', async ({ browser }) => {
  const { workspaceId } = loadStory();
  const { page, context } = await adminPage(browser);
  // A demo that isn't published yet. It may be on a page, but visitors don't see it.
  await page.goto(`/w/${workspaceId}`);
  await page.getByRole('button', { name: 'New demo' }).click();
  await page.getByLabel('Demo title').fill('Unfinished idea');
  await saved(page);
  await page.goto(`/w/${workspaceId}`);
  await page.getByRole('link', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'New page' }).click();
  await page.getByLabel('Name').fill('Product tours');
  await page.getByRole('button', { name: 'Create page' }).click();
  await expect(page.getByRole('heading', { name: 'Product tours' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Switch on' })).toBeDisabled();
  await page.getByLabel('Section title').fill('Start here');
  const add = page.getByLabel('Add a demo: Demos');
  await add.selectOption({ label: 'Choose your path' });
  await add.selectOption({ label: 'Unfinished idea (not published, so not shown)' });
  await page.getByRole('button', { name: 'Move Choose your path down' }).click();
  await page.getByRole('button', { name: 'Switch on' }).click();
  await expect(page.getByText('The page is live.')).toBeVisible();
  const link = await page.getByRole('textbox', { name: 'Link' }).inputValue();
  const code = await page.getByRole('textbox', { name: 'Code' }).inputValue();
  expect(code).toContain('/embed/p/');

  const visitor = await newVisitor(browser, { viewport: { width: 320, height: 640 } });
  await visitor.page.goto(link);
  await expect(visitor.page.getByRole('heading', { name: 'Start here' })).toBeVisible();
  await noSidewaysScroll(visitor.page);
  await expect(visitor.page.getByRole('listitem')).toHaveCount(1);
  await visitor.page.getByRole('link', { name: 'Choose your path' }).click();
  await expect(visitor.page).toHaveURL(new RegExp(`/d/${publicId}$`));

  // The hub: search, open a demo in place, and go back to the same search.
  const hub = visitor.page;
  await hub.goto(link.replace('/p/', '/embed/p/'));
  await hub.getByRole('searchbox', { name: 'Search demos' }).fill('path');
  await hub.getByRole('button', { name: 'Search' }).click();
  await expect(hub.getByRole('listitem')).toHaveCount(1);
  await hub.getByRole('link', { name: 'Choose your path' }).click();
  await expect(
    hub.frameLocator('iframe').getByRole('region', { name: /Interactive demo/ }),
  ).toBeVisible();
  await noSidewaysScroll(hub);
  await hub.getByRole('link', { name: 'Back to all demos' }).click();
  await expect(hub.getByRole('searchbox')).toHaveValue('path');
  await visitor.context.close();

  await page.getByRole('button', { name: 'Switch off' }).click();
  await expect(page.getByText('The page is off.')).toBeVisible();
  expect((await page.request.get(link)).status()).toBe(404);
  await context.close();
});

test('a routing page asks first and then shows the demos that fit', async ({ browser }) => {
  const { workspaceId } = loadStory();
  const { page, context } = await adminPage(browser);
  await page.goto(`/w/${workspaceId}/pages`);
  await page.getByRole('button', { name: 'New page' }).click();
  await page.getByLabel('Name').fill('Find your demo');
  await page.getByLabel(/^Routing page/).check();
  await page.getByRole('button', { name: 'Create page' }).click();
  await page.getByRole('button', { name: 'Add question' }).click();
  await page.getByRole('textbox', { name: 'Question 1' }).fill('What is your job?');
  await page.getByRole('textbox', { name: 'Answer 1' }).fill('Admin');
  await page.getByRole('textbox', { name: 'Answer 2' }).fill('Something else');
  await page.getByRole('button', { name: 'Add rule' }).click();
  await page
    .getByLabel('When the answer to "What is your job?" is')
    .selectOption({ label: 'Admin' });
  await page.getByLabel('Add a demo: Show these demos').selectOption({ label: 'Choose your path' });
  await page
    .getByLabel('Add a demo: If no rule fits')
    .selectOption({ label: 'Unfinished idea (not published, so not shown)' });
  await page.getByRole('button', { name: 'Switch on' }).click();
  await expect(page.getByText('The page is live.')).toBeVisible();
  const link = await page.getByRole('textbox', { name: 'Link' }).inputValue();

  const visitor = await newVisitor(browser, { viewport: { width: 320, height: 640 } });
  await visitor.page.goto(link);
  await noSidewaysScroll(visitor.page);
  await visitor.page.getByRole('radio', { name: 'Admin' }).check();
  await visitor.page.getByRole('button', { name: 'Show demos' }).click();
  await expect(visitor.page.getByRole('link', { name: 'Choose your path' })).toBeVisible();
  await visitor.page.getByRole('link', { name: 'Change answers' }).click();
  await expect(visitor.page.getByRole('radio', { name: 'Admin' })).toBeChecked();
  await visitor.page.getByRole('radio', { name: 'Something else' }).check();
  await visitor.page.getByRole('button', { name: 'Show demos' }).click();
  await expect(visitor.page.getByText('You answered: Something else.')).toBeVisible();
  await expect(visitor.page.getByRole('link', { name: 'Choose your path' })).toBeHidden();
  await expect(visitor.page.getByText('There are no demos here at the moment.')).toBeVisible();
  await visitor.context.close();
  await context.close();
});
