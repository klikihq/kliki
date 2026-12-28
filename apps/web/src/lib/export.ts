import 'server-only';
import { createHash } from 'node:crypto';
import { brand } from '@kliki/brand';
import { db } from '@kliki/db';
import { PageError, type SavedPage } from '@kliki/page';
import { PLAYER_DATA_ID, PLAYER_ROOT_ID, type PlayerImage } from '@kliki/player';
import {
  pageJs,
  pageScriptHash,
  playerCss,
  playerJs,
  playerScriptHash,
} from '@kliki/player/bundle';
import {
  DEMO_FILE_KIND,
  DEMO_FILE_SCRIPT_ID,
  DEMO_FORMAT_VERSION,
  DEMO_LIMITS,
  DemoContent,
  DemoFileError,
  extractDemoFileJson,
  jsonForScript,
  readDemoFile,
  imageAssetIds,
  pageAssetIds,
  videoAssetIds,
  voiceAssetIds,
  voiceSounds,
  type DemoFile,
  type FileAudio,
  type FileImage,
  type FileVideo,
  type Target,
} from '@kliki/schema';
import { readAssetBytes, storeAudio, storeImportedImage, storeVideo } from './assets';
import { silence } from './audio';
import { audit } from './audit';
import { createDemoFromContent, getDraft } from './demos';
import { escapeHtml } from './html';
import { getT } from './i18n';
import { bakePages, importPage, pagesForFile, storePageFile } from './page-assets';
import { toPlayerData } from './player-data';
import { themeFor } from './theme';
import { requireAccess } from './workspaces';

/** Largest file accepted for import. */
export const MAX_IMPORT_BYTES = 150 * 1024 * 1024;
/** Images in an export are at most this wide; full-size masters can be far bigger than needed. */
const EXPORT_WIDTH = 2400;

const asType = (mime: string): FileImage['type'] =>
  mime === 'image/png' || mime === 'image/jpeg' ? mime : 'image/webp';

async function fileImages(workspaceId: string, ids: string[]): Promise<Record<string, FileImage>> {
  if (!ids.length) return {};
  const assets = await db.asset.findMany({
    where: { workspaceId, id: { in: [...new Set(ids)] } },
    include: { variants: { orderBy: { width: 'asc' } } },
  });
  const out: Record<string, FileImage> = {};
  for (const asset of assets) {
    const variant = asset.variants.filter((v) => v.width <= EXPORT_WIDTH).at(-1);
    const source = variant
      ? { key: variant.key, mime: variant.mime, width: variant.width, height: variant.height }
      : { key: asset.key, mime: asset.mime, width: asset.width, height: asset.height };
    const bytes = await readAssetBytes(source.key);
    out[asset.id] = {
      type: asType(source.mime),
      width: source.width,
      height: source.height,
      data: bytes.toString('base64'),
    };
  }
  return out;
}

async function fileAudio(
  workspaceId: string,
  content: DemoContent,
): Promise<Record<string, FileAudio>> {
  const seconds = new Map(
    content.steps.flatMap((s) => voiceSounds(s.voice).map((v) => [v.assetId, v.seconds] as const)),
  );
  const assets = await db.asset.findMany({
    where: { workspaceId, kind: 'audio', id: { in: voiceAssetIds(content) } },
  });
  const out: Record<string, FileAudio> = {};
  for (const asset of assets)
    out[asset.id] = {
      type: 'audio/wav',
      seconds: seconds.get(asset.id)!,
      ai: !!asset.ai,
      data: (asset.silencedAt
        ? silence(seconds.get(asset.id)!)
        : await readAssetBytes(asset.key)
      ).toString('base64'),
    };
  return out;
}

async function fileVideos(
  workspaceId: string,
  content: DemoContent,
): Promise<Record<string, FileVideo>> {
  const out: Record<string, FileVideo> = {};
  for (const asset of await db.asset.findMany({
    where: { workspaceId, kind: 'video', id: { in: videoAssetIds(content) } },
  }))
    out[asset.id] = {
      type: 'video/mp4',
      data: (await readAssetBytes(asset.key)).toString('base64'),
    };
  return out;
}

const sha256 = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

/**
 * Builds the exported page: plays with no network access and can be imported again.
 * `script` runs in it too, before the player starts.
 */
export function standaloneHtml(file: DemoFile, script = ''): string {
  const t = getT();
  const images = new Map<string, PlayerImage>(
    Object.entries(file.images).map(([id, image]) => [
      id,
      { src: `ref:${id}`, width: image.width, height: image.height },
    ]),
  );
  const logo = file.theme.logo
    ? { src: 'ref:logo', width: file.theme.logo.width, height: file.theme.logo.height }
    : null;
  const hasPages = Object.keys(file.pages).length > 0;
  const data = toPlayerData(
    file.demo,
    { ...file.theme, logoAssetId: null },
    images,
    logo,
    'file',
    {},
    new Map(
      [...Object.keys(file.audio), ...Object.keys(file.videos)].map((id) => [id, `ref:${id}`]),
    ),
    {
      pages: new Map(
        Object.entries(file.pages as Record<string, SavedPage>).map(([id, p]) => [
          id,
          { src: `ref:${id}`, width: p.width, height: p.height },
        ]),
      ),
      files: {},
    },
    new Set(Object.entries(file.audio).flatMap(([id, a]) => (a.ai ? [id] : []))),
  );
  if (hasPages) data.pageScript = { text: pageJs, hash: pageScriptHash };
  const csp = [
    "default-src 'none'",
    'img-src data:',
    ...(Object.keys(file.audio).length || Object.keys(file.videos).length
      ? ['media-src data: blob:']
      : []),
    ...(hasPages ? ['font-src data:', 'frame-src data:'] : []),
    `style-src ${sha256(playerCss)}`,
    `script-src '${playerScriptHash}'${hasPages ? ` '${pageScriptHash}'` : ''}${script ? ` ${sha256(script)}` : ''}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  const title = file.demo.title || brand.name;
  return `<!doctype html>
<html lang="${escapeHtml(file.demo.language)}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="generator" content="${escapeHtml(brand.name)}">
<title>${escapeHtml(title)}</title>
<style>${playerCss}</style>
</head>
<body class="kp-page">
<main class="kp-main kp-main--file">
<div id="${PLAYER_ROOT_ID}" class="kp-host" data-failed="${escapeHtml(t('player.failed'))}"><noscript>${escapeHtml(t('player.noScript'))}</noscript></div>
</main>
<script type="application/json" id="${DEMO_FILE_SCRIPT_ID}">${jsonForScript(file)}</script>
<script type="application/json" id="${PLAYER_DATA_ID}">${jsonForScript(data)}</script>
<script>${playerJs}</script>${script ? `\n<script>${script}</script>` : ''}
</body>
</html>
`;
}

/** The draft as a single offline HTML file. Anyone who can view the demo may export it. */
export async function exportDemo(actorId: string, demoId: string, script = '') {
  const { demo, content: draft } = await getDraft(actorId, demoId);
  // Whoever gets the file must not find what was changed or hidden in it.
  const content = await bakePages(actorId, demo.workspaceId, draft);
  const theme = await themeFor(demo.workspaceId);
  const ids = imageAssetIds(content);
  const images = await fileImages(demo.workspaceId, ids);
  if (ids.some((id) => !images[id])) throw new Error('An image of this demo is missing.');
  const audio = await fileAudio(demo.workspaceId, content);
  if (voiceAssetIds(content).some((id) => !audio[id]))
    throw new Error('A recording of this demo is missing.');
  const videos = await fileVideos(demo.workspaceId, content);
  if (videoAssetIds(content).some((id) => !videos[id]))
    throw new Error('A clip of this demo is missing.');
  const logo = theme.logoAssetId
    ? ((await fileImages(demo.workspaceId, [theme.logoAssetId]))[theme.logoAssetId] ?? null)
    : null;
  const { logoAssetId: _unused, ...themeValues } = theme;
  const file: DemoFile = {
    kind: DEMO_FILE_KIND,
    version: DEMO_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    demo: content,
    theme: { ...themeValues, logo },
    images,
    audio,
    videos,
    ...(await pagesForFile(demo.workspaceId, pageAssetIds(content))),
  };
  await audit(db, {
    action: 'demo.export',
    actorId,
    workspaceId: demo.workspaceId,
    targetType: 'demo',
    targetId: demo.id,
  });
  return { html: standaloneHtml(file, script), title: content.title };
}

export function exportFileName(title: string, ending = 'html'): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .toLowerCase()
    .slice(0, 60);
  return `${slug || 'demo'}.${ending}`;
}

/**
 * Creates a demo from an exported file. Only the JSON data is read; the
 * file's scripts are never run. Every image is checked and re-encoded like an
 * upload. The workspace's own theme applies, not the file's.
 */
export async function importDemo(actorId: string, workspaceId: string, html: string) {
  await requireAccess(workspaceId, actorId, 'demos.edit');
  const file = readDemoFile(extractDemoFileJson(html));
  const ids = new Map<string, string>();
  for (const id of imageAssetIds(file.demo)) {
    if (ids.has(id)) continue;
    const image = file.images[id];
    if (!image) throw new DemoFileError('invalid');
    const asset = await storeImportedImage(actorId, workspaceId, Buffer.from(image.data, 'base64'));
    ids.set(id, asset.id);
  }
  const recordings = new Map<string, { assetId: string; seconds: number }>();
  for (const id of voiceAssetIds(file.demo)) {
    if (recordings.has(id)) continue;
    const audio = file.audio[id];
    if (!audio) throw new DemoFileError('invalid');
    const stored = await storeAudio(actorId, workspaceId, Buffer.from(audio.data, 'base64'), {
      ai: audio.ai ? 'standard' : null,
    });
    recordings.set(id, { assetId: stored.id, seconds: stored.seconds });
  }
  const clips = new Map<string, Omit<Awaited<ReturnType<typeof storeVideo>>, 'id'>>();
  const clipIds = new Map<string, string>();
  for (const id of new Set(videoAssetIds(file.demo))) {
    const video = file.videos[id];
    if (!video) throw new DemoFileError('invalid');
    const bytes = Buffer.from(video.data, 'base64');
    if (bytes.byteLength > DEMO_LIMITS.videoBytes) throw new DemoFileError('invalid');
    const { id: stored, ...shape } = await storeVideo(actorId, workspaceId, bytes);
    clips.set(id, shape);
    clipIds.set(id, stored);
  }
  const pages = new Map<string, string>();
  if (pageAssetIds(file.demo).length) {
    const names = new Map<string, string>();
    for (const [name, f] of Object.entries(file.pageFiles)) {
      const bytes = Buffer.from(f.data, 'base64');
      // Named by what they hold, so a file under a wrong name is left out.
      if (createHash('sha256').update(bytes).digest('hex') !== name) continue;
      if (await storePageFile(workspaceId, bytes)) names.set(name, name);
    }
    for (const id of new Set(pageAssetIds(file.demo)))
      pages.set(
        id,
        await importPage(actorId, workspaceId, file.pages[id], names).catch((error: unknown) => {
          // Anything else is a fault of ours, not of the file.
          throw error instanceof PageError ? new DemoFileError('invalid') : error;
        }),
      );
  }
  // Demos have other addresses here. The editor asks for a new choice before publishing.
  const target = (t: Target | null): Target | null =>
    t?.to === 'demo' ? { to: 'demo', demo: '' } : t;
  const content = DemoContent.parse({
    ...file.demo,
    // Our files never hold a page that was put away, so one in here is not ours.
    steps: file.demo.steps.map(({ pageAside: _unknown, ...s }) => ({
      ...s,
      assetId: s.assetId ? ids.get(s.assetId)! : null,
      voice: s.voice
        ? {
            ...s.voice,
            ...recordings.get(s.voice.assetId)!,
            langs: Object.fromEntries(
              Object.entries(s.voice.langs).map(([lang, sound]) => [
                lang,
                { ...sound, ...recordings.get(sound.assetId)! },
              ]),
            ),
          }
        : null,
      video: s.video
        ? {
            ...s.video,
            ...clips.get(s.video.assetId)!,
            assetId: clipIds.get(s.video.assetId)!,
          }
        : null,
      page: s.page
        ? {
            ...s.page,
            assetId: pages.get(s.page.assetId)!,
            edits: s.page.edits.map((e) =>
              e.type === 'image' ? { ...e, assetId: ids.get(e.assetId)! } : e,
            ),
            links: s.page.links.map((l) => ({ ...l, target: target(l.target)! })),
          }
        : null,
      next: target(s.next),
      choices: s.choices.map((c) => ({ ...c, target: target(c.target) })),
    })),
  });
  return createDemoFromContent(actorId, workspaceId, content);
}
