import 'server-only';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { db } from '@kliki/db';
import {
  cleanPage,
  editPage,
  filesOf,
  PAGE_LIMITS,
  PageError,
  recleanPage,
  type CapturedNode,
  type SavedPage,
} from '@kliki/page';
import type { DemoContent, FilePageFile } from '@kliki/schema';
import { newKey, signedAppUrl } from '@kliki/storage';
import { z } from 'zod';
import { getEnv } from '@/env';
import { readAssetBytes } from './assets';
import { fileSigningSecret, getStorage } from './storage';
import { WorkspaceError } from './workspaces';

/**
 * Saved copies of web pages. A page is an asset of the kind "page": cleaned JSON,
 * compressed. The pictures and fonts it shows are files of their own, named by
 * their SHA-256 and shared by all pages of the workspace.
 */

const HASH = /^[0-9a-f]{64}$/;
const compress = promisify(gzip);
const expand = promisify(gunzip);

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

/** What a file really is, whatever its server called it. null = nothing a page may show. */
export function pageFileType(bytes: Uint8Array): string | null {
  const start = Buffer.from(bytes.subarray(0, 1024));
  const at = (offset: number, text: string) =>
    start.subarray(offset, offset + text.length).toString('latin1') === text;
  if (at(0, '\x89PNG\r\n\x1a\n')) return 'image/png';
  if (at(0, '\xff\xd8\xff')) return 'image/jpeg';
  if (at(0, 'GIF8')) return 'image/gif';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp';
  if (at(4, 'ftypavi')) return 'image/avif';
  if (at(0, '\x00\x00\x01\x00')) return 'image/x-icon';
  if (at(0, 'BM')) return 'image/bmp';
  if (at(0, 'wOF2')) return 'font/woff2';
  if (at(0, 'wOFF')) return 'font/woff';
  if (at(0, 'OTTO')) return 'font/otf';
  if (at(0, '\x00\x01\x00\x00') || at(0, 'true')) return 'font/ttf';
  // Shown only as a picture, where nothing in it can run or load.
  if (/^\uFEFF?\s*(<\?xml|<!--|<!doctype svg|<svg)/i.test(start.toString('utf8')))
    return Buffer.from(bytes).includes('<svg') ? 'image/svg+xml' : null;
  return null;
}

/** Which of these files the workspace doesn't have yet. */
export async function missingPageFiles(workspaceId: string, hashes: string[]): Promise<string[]> {
  const wanted = [...new Set(hashes)].filter((h) => HASH.test(h));
  // Said to be needed now, so the clean-up leaves them.
  const found = await db.$transaction(async (tx) => {
    const where = { workspaceId, hash: { in: wanted } };
    await tx.pageFile.updateMany({ where, data: { wantedAt: new Date() } });
    return tx.pageFile.findMany({ where, select: { hash: true } });
  });
  const have = new Set(found.map((f) => f.hash));
  return wanted.filter((h) => !have.has(h));
}

/** Stores one file. Returns its name, or null if pages can't show it. */
export async function storePageFile(
  workspaceId: string,
  bytes: Uint8Array,
): Promise<string | null> {
  const mime = bytes.byteLength <= PAGE_LIMITS.fileBytes ? pageFileType(bytes) : null;
  if (!mime) return null;
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (!(await missingPageFiles(workspaceId, [hash])).length) return hash;
  const key = newKey(workspaceId, 'pagefile', 'bin');
  await getStorage().put(key, bytes, { contentType: mime });
  const { count } = await db.pageFile.createMany({
    data: [{ workspaceId, hash, key, mime, bytes: bytes.byteLength }],
    skipDuplicates: true,
  });
  // Someone else stored it at the same moment.
  if (!count) await getStorage().delete(key);
  return hash;
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

const Side = z.number().int().min(50).max(20_000);
export const PageUpload = z.object({
  page: z.custom<CapturedNode>((v) => !!v && typeof v === 'object'),
  width: Side,
  height: Side,
  scroll: z.tuple([z.number().min(0).max(1e7), z.number().min(0).max(1e7)]),
  quirks: z.boolean(),
  clicked: z.number().int().nullable(),
  /** Addresses in the page -> SHA-256 of what was there. */
  files: z.record(z.string().max(8000), z.string().regex(HASH)),
});
export type PageUpload = z.infer<typeof PageUpload>;

/** Reads a compressed upload, never more than allowed however well it was packed. */
export async function readPageUpload(body: Uint8Array): Promise<PageUpload> {
  let text: string;
  try {
    text = (await expand(body, { maxOutputLength: PAGE_LIMITS.bytes })).toString('utf8');
  } catch (error) {
    throw new PageError(
      (error as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE' ? 'too_large' : 'invalid',
    );
  }
  try {
    return PageUpload.parse(JSON.parse(text));
  } catch {
    throw new PageError('invalid');
  }
}

async function storePage(actorId: string, workspaceId: string, page: SavedPage) {
  const bytes = await compress(JSON.stringify(page));
  const key = newKey(workspaceId, 'page', 'gz');
  await getStorage().put(key, bytes, { contentType: 'application/json' });
  try {
    const wanted = filesOf(page).filter((h) => HASH.test(h));
    const have = await db.pageFile.findMany({
      where: { workspaceId, hash: { in: wanted } },
      select: { hash: true },
    });
    return await db.asset.create({
      data: {
        workspaceId,
        kind: 'page',
        key,
        mime: 'application/json',
        width: page.width,
        height: page.height,
        bytes: bytes.byteLength,
        createdById: actorId,
        pageFiles: { create: have.map(({ hash }) => ({ workspaceId, hash })) },
      },
    });
  } catch (error) {
    await getStorage()
      .delete(key)
      .catch(() => undefined);
    throw error;
  }
}

/** Cleans what a recorder sent and stores it. The caller has checked the actor may edit demos. */
export async function createPageAsset(actorId: string, workspaceId: string, upload: PageUpload) {
  const files = new Map(Object.entries(upload.files));
  const missing = new Set(await missingPageFiles(workspaceId, [...files.values()]));
  const { page, clicked } = cleanPage(upload.page, {
    ...upload,
    file: (url) => {
      const hash = files.get(url);
      return hash && !missing.has(hash) ? `file:${hash}` : null;
    },
  });
  const asset = await storePage(actorId, workspaceId, page);
  return { id: asset.id, clicked };
}

/** Stores a page from an imported demo. It is cleaned like one from a recorder. */
export async function importPage(
  actorId: string,
  workspaceId: string,
  page: unknown,
  files: ReadonlyMap<string, string>,
) {
  const parsed = ImportedPage.safeParse(page);
  if (!parsed.success) throw new PageError('invalid');
  const saved = parsed.data as unknown as SavedPage;
  const clean = recleanPage(saved, (id) => files.get(id) ?? null);
  return (await storePage(actorId, workspaceId, clean)).id;
}
const ImportedPage = z.object({
  v: z.literal(1),
  width: Side,
  height: Side,
  scroll: z.tuple([z.number(), z.number()]),
  quirks: z.boolean(),
  root: z.object({ k: z.number(), tag: z.literal('html') }).loose(),
  problems: z.array(z.enum(['frames', 'media', 'files', 'styles'])),
});

export async function pageOf(workspaceId: string, assetId: string): Promise<SavedPage> {
  const asset = await db.asset.findFirst({ where: { id: assetId, workspaceId, kind: 'page' } });
  if (!asset) throw new WorkspaceError('not_found');
  return JSON.parse((await expand(await readAssetBytes(asset.key))).toString('utf8')) as SavedPage;
}

/**
 * Makes the changes part of the pages, for everyone who isn't in the workspace.
 * What was changed or hidden is not in what they get: not in the page, and not in
 * the picture that was taken of it.
 */
export async function bakePages(
  actorId: string,
  workspaceId: string,
  content: DemoContent,
): Promise<DemoContent> {
  const steps = [];
  for (const { pageAside: _notForViewers, ...step } of content.steps) {
    if (!step.page?.edits.length) {
      steps.push(step);
      continue;
    }
    const page = editPage(await pageOf(workspaceId, step.page.assetId), step.page.edits);
    const files = await db.asset.findMany({
      where: {
        workspaceId,
        kind: 'img',
        id: { in: step.page.edits.flatMap((e) => (e.type === 'image' ? [e.assetId] : [])) },
      },
    });
    // Replaced pictures become files of the page like all others.
    const names = new Map<string, string>();
    for (const f of files) {
      const hash = await storePageFile(workspaceId, await readAssetBytes(f.key));
      if (hash) names.set(f.id, hash);
    }
    const text = JSON.stringify(page).replace(
      /"file:([0-9a-f-]{36})"/g,
      (_, id: string) => `"file:${names.get(id) ?? ''}"`,
    );
    const baked = await storePage(actorId, workspaceId, JSON.parse(text) as SavedPage);
    steps.push({
      ...step,
      assetId: null,
      page: { ...step.page, assetId: baked.id, edits: [] },
    });
  }
  return { ...content, steps };
}

// ---------------------------------------------------------------------------
// Handing out
// ---------------------------------------------------------------------------

export type SignedPages = {
  /** Page asset -> its address and size. */
  pages: Map<string, { src: string; width: number; height: number }>;
  /** File name in the pages -> its address. */
  files: Record<string, string>;
};

/** Short-lived links to a workspace's saved pages and everything they show. */
export async function signPages(
  workspaceId: string,
  ids: string[],
  expiresInSeconds: number,
): Promise<SignedPages> {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return { pages: new Map(), files: {} };
  const assets = await db.asset.findMany({
    where: { workspaceId, kind: 'page', id: { in: wanted } },
    include: { pageFiles: { include: { file: { select: { key: true } } } } },
  });
  const secret = fileSigningSecret();
  const link = (key: string) => signedAppUrl(getEnv().APP_URL, secret, key, expiresInSeconds);
  const files: Record<string, string> = {};
  for (const a of assets) for (const f of a.pageFiles) files[f.hash] ??= link(f.file.key);
  return {
    pages: new Map(
      assets.map((a) => [a.id, { src: link(a.key), width: a.width, height: a.height }]),
    ),
    files,
  };
}

/** Pages and their files as data, for a demo in one HTML file. */
export async function pagesForFile(workspaceId: string, ids: string[]) {
  const pages: Record<string, SavedPage> = {};
  for (const id of new Set(ids)) pages[id] = await pageOf(workspaceId, id);
  const hashes = [...new Set(Object.values(pages).flatMap(filesOf))].filter((h) => HASH.test(h));
  const pageFiles: Record<string, FilePageFile> = {};
  for (const f of await db.pageFile.findMany({ where: { workspaceId, hash: { in: hashes } } }))
    pageFiles[f.hash] = { type: f.mime, data: (await readAssetBytes(f.key)).toString('base64') };
  return { pages, pageFiles };
}
