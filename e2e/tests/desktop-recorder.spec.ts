import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { call, connectTo, uploadRecording } from '@kliki/capture/send';
import { expect, test } from '@playwright/test';
import { admin, loadStory, newVisitor, signIn } from './helpers';

/**
 * How the desktop recorder connects and uploads, against the real server. The
 * program itself has tests of its own in apps/desktop, which need a screen.
 */
test('a program on this computer connects through the browser and uploads a demo', async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await newVisitor(browser, { baseURL });
  await signIn(page, admin.email, admin.password);
  await page.waitForURL(/\/w\//);

  const listener = createServer();
  await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', resolve));
  const redirect = `http://127.0.0.1:${(listener.address() as AddressInfo).port}/connected`;
  const token = await connectTo(baseURL!, {
    name: 'Recorder on Windows',
    redirect,
    open: async (url) => {
      const answer = new Promise<string>((resolve) => {
        listener.on('request', (request, response) => {
          response.setHeader('Connection', 'close');
          response.end('You can close this tab.');
          if (request.url!.startsWith('/connected?')) resolve(redirect + request.url!.slice(10));
        });
      });
      await page.goto(url);
      await expect(page.getByText('"Recorder on Windows" wants to record demos')).toBeVisible();
      await page.getByRole('button', { name: 'Connect' }).click();
      return answer;
    },
  });
  await expect(page.getByText('You can close this tab.')).toBeVisible();
  listener.close();

  const image = await page.screenshot();
  const steps = (['click', 'right_click', 'manual'] as const).map((action, index) => ({
    details: {
      id: randomUUID(),
      index,
      action,
      click: action === 'manual' ? null : { x: 50, y: 50 },
      box: null,
      label: '',
      role: '',
      pageTitle: 'Notes',
      viewport: { width: 1280, height: 720, scale: 1 },
      caption: action === 'manual' ? '' : `Step ${index + 1}.`,
      uncertain: false,
    },
    image: () => new Blob([new Uint8Array(image)], { type: 'image/png' }),
  }));
  const url = await uploadRecording(
    { id: randomUUID(), server: baseURL!, workspaceId: loadStory().workspaceId },
    steps,
    token,
    () => {},
  );
  await page.goto(url);
  await expect(
    page.getByRole('listbox', { name: 'Steps' }).getByRole('option').nth(1),
  ).toContainText('Step 2.');

  await page.goto('/recorders');
  await expect(page.getByRole('link', { name: 'Desktop recorder downloads' })).toBeVisible();
  await page.getByRole('button', { name: 'Disconnect Recorder on Windows' }).click();
  await expect(page.getByText('Recorder on Windows')).toBeHidden();
  await expect(call(baseURL!, token, '/me')).rejects.toThrow('signed_out');
  await context.close();
});
