import 'server-only';
import { createHash } from 'node:crypto';
import { db } from '@kliki/db';
import { fontStacks, textColorOn } from '@kliki/schema';
import { z } from 'zod';
import { getEnv } from '@/env';
import {
  PUBLIC_LINK_SECONDS,
  readAssetBytes,
  signAssets,
  signMedia,
  storeImportedImage,
  storeVideo,
} from './assets';
import { demoFor, newPublicId } from './demos';
import { escapeHtml as h } from './html';
import { getT } from './i18n';
import { socialImage } from './images';
import { htmlResponse, messagePage, playerCsp, shell } from './player-page';
import { pageStylesPath, topBar } from './public-page';
import { RuleError } from './rule-error';
import { fileOrigin } from './storage';
import { themeFor } from './theme';
import { WorkspaceError } from './workspaces';

/** Finished videos on a page of their own (/v/:code). */
const MOST = 100;
export const ShareVideo = z.object({
  title: z.string().trim().min(1).max(300),
  /** WebVTT, made in the browser from the words of the storyboard. */
  subtitles: z.string().max(60_000),
  /** The voice recordings in it. */
  sounds: z.array(z.uuid()).max(200),
});

export type VideoLinkInfo = {
  id: string;
  url: string;
  title: string;
  opened: number;
  played: number;
  finished: number;
  createdAt: string;
};
const COUNTS = {
  id: true,
  code: true,
  title: true,
  opened: true,
  played: true,
  finished: true,
  createdAt: true,
};
type Row = Omit<VideoLinkInfo, 'url' | 'createdAt'> & { code: string; createdAt: Date };
const info = ({ code, createdAt, ...rest }: Row): VideoLinkInfo => ({
  ...rest,
  url: `${new URL(getEnv().APP_URL).origin}/v/${code}`,
  createdAt: createdAt.toISOString(),
});

export async function shareVideo(
  actorId: string,
  demoId: string,
  raw: unknown,
  film: Uint8Array,
  poster: Uint8Array,
): Promise<VideoLinkInfo> {
  const { title, subtitles, sounds } = ShareVideo.parse(raw);
  const { demo } = await demoFor(actorId, demoId, 'demos.publish');
  const { workspaceId } = demo;
  if ((await db.videoLink.count({ where: { demoId } })) >= MOST)
    throw new RuleError('video.errors.linksFull');
  const soundIds = [...new Set(sounds)];
  // A voice that was taken back is in no film that goes out.
  const voices = await db.asset.findMany({
    where: { workspaceId, kind: 'audio', silencedAt: null, id: { in: soundIds } },
    select: { ai: true },
  });
  if (voices.length !== soundIds.length) throw new RuleError('video.errors.voice');
  const video = await storeVideo(actorId, workspaceId, film);
  const { id: posterId } = await storeImportedImage(actorId, workspaceId, poster);
  const row = await db.videoLink.create({
    data: {
      code: newPublicId(),
      workspaceId,
      demoId,
      title,
      filmId: video.id,
      posterId,
      seconds: video.seconds,
      width: video.width,
      height: video.height,
      subtitles,
      aiVoice: voices.some((v) => v.ai),
      soundIds,
      createdById: actorId,
    },
    select: COUNTS,
  });
  return info(row);
}

export async function listVideoLinks(actorId: string, demoId: string): Promise<VideoLinkInfo[]> {
  await demoFor(actorId, demoId, 'demos.view');
  const rows = await db.videoLink.findMany({
    where: { demoId },
    orderBy: { createdAt: 'desc' },
    select: COUNTS,
  });
  return rows.map(info);
}

/** The page is gone at once; its files go with the next clean-up. */
export async function deleteVideoLink(actorId: string, demoId: string, id: string) {
  await demoFor(actorId, demoId, 'demos.publish');
  const { count } = await db.videoLink.deleteMany({ where: { id, demoId } });
  if (!count) throw new WorkspaceError('not_found');
}

const CODE = /^[\w-]{8,24}$/;
const find = (code: string) =>
  CODE.test(code)
    ? db.videoLink.findFirst({
        where: { code, demo: { deletedAt: null } },
        include: { demo: true },
      })
    : null;

export const VideoEvent = z.enum(['opened', 'played', 'finished']);
/** Only numbers are kept, nothing about who watched. */
export async function countVideo(code: string, event: z.infer<typeof VideoEvent>) {
  if (!CODE.test(code)) return;
  await db.videoLink.updateMany({ where: { code }, data: { [event]: { increment: 1 } } });
}

/** The small picture other sites show for the link. */
export async function videoPoster(code: string): Promise<Uint8Array | null> {
  const link = await find(code);
  const asset = link && (await db.asset.findUnique({ where: { id: link.posterId } }));
  return asset ? socialImage(await readAssetBytes(asset.key)) : null;
}
export async function videoSubtitles(code: string): Promise<string | null> {
  return (await find(code))?.subtitles || null;
}

/** Says when the film was opened, started and seen to its end, once each. */
const script = `(()=>{const f=document.querySelector('video'),said={};const say=(e)=>{if(said[e])return;said[e]=1;fetch(location.pathname+'/seen',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({event:e}),keepalive:true}).catch(()=>{})};say('opened');f.addEventListener('playing',()=>say('played'));f.addEventListener('ended',()=>say('finished'))})()`;
const sha = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

const css = `.film{padding-top:28px}.film video{display:block;width:100%;height:auto;margin:0 auto;background:#000;border-radius:var(--radius)}.film .tall{max-width:420px;margin:0 auto}.film h1{font-size:1.5rem;margin:20px 0 0}.film .row{display:flex;flex-wrap:wrap;align-items:center;gap:12px 20px;margin-top:16px}.film .go{display:inline-flex;align-items:center;min-height:44px;padding:0 20px;border-radius:var(--radius);background:var(--color);color:var(--on);font-weight:600;text-decoration:none}.film small{color:#5b5a66}`;

export async function serveVideoPage(code: string): Promise<Response> {
  const t = getT();
  const link = await find(code);
  const [film] = link ? await signMedia(link.workspaceId, [link.filmId], PUBLIC_LINK_SECONDS) : [];
  if (!link || !film)
    return htmlResponse(messagePage(t('publicVideo.missingTitle'), t('publicVideo.missingBody')), {
      status: 404,
      csp: playerCsp("'none'"),
      headers: { 'X-Frame-Options': 'DENY' },
    });
  const theme = await themeFor(link.workspaceId);
  const images = await signAssets(
    link.workspaceId,
    [link.posterId, ...(theme.logoAssetId ? [theme.logoAssetId] : [])],
    PUBLIC_LINK_SECONDS,
  );
  const poster = images.find((i) => i.id === link.posterId);
  const logo = images.find((i) => i.id === theme.logoAssetId);
  const vars = `:root{--color:${theme.color};--on:${textColorOn(theme.color)};--font:${fontStacks[theme.font]};--radius:${theme.radius}px}${css}.film video{max-width:calc(max(100dvh - 230px,300px)*${(link.width / link.height).toFixed(4)})}`;
  const files = fileOrigin();
  const csp = [
    "default-src 'none'",
    `script-src ${sha(script)}`,
    `style-src 'self' ${sha(vars)}`,
    `img-src 'self' ${files}`,
    `media-src 'self' ${files}`,
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
  const origin = new URL(getEnv().APP_URL).origin;
  // Only a demo that is online can be tried.
  const live =
    !!link.demo.publishedVersionId && !(link.demo.expiresAt && link.demo.expiresAt < new Date());
  const head = [
    '<meta name="robots" content="noindex, nofollow">',
    '<meta name="referrer" content="strict-origin-when-cross-origin">',
    '<meta property="og:type" content="video.other">',
    `<meta property="og:title" content="${h(link.title)}">`,
    `<meta property="og:url" content="${h(`${origin}/v/${code}`)}">`,
    `<meta property="og:image" content="${h(`${origin}/v/${code}/picture`)}">`,
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta name="twitter:card" content="summary_large_image">',
    `<style>${vars}</style>`,
  ].join('\n');
  const body = `${topBar(logo ? `<img class="logo" src="${h(logo.src)}" alt="">` : '', 'page')}<main class="film">
<div${link.height > link.width ? ' class="tall"' : ''}><video controls playsinline preload="metadata" width="${link.width}" height="${link.height}"${poster ? ` poster="${h(poster.src)}"` : ''} aria-label="${h(link.title)}" src="${h(film.src)}">${
    link.subtitles
      ? `<track kind="subtitles" src="/v/${code}/subtitles" label="${h(t('publicVideo.subtitles'))}">`
      : ''
  }</video></div>
<h1>${h(link.title)}</h1>
<div class="row">${live ? `<a class="go" href="/d/${h(link.demo.publicId)}">${h(t('publicVideo.tryIt'))}</a>` : ''}${link.aiVoice ? `<small>${h(t('publicVideo.aiVoice'))}</small>` : ''}</div>
</main><script>${script}</script>`;
  return htmlResponse(shell(link.title, head, body, '', pageStylesPath), {
    csp,
    headers: { 'X-Frame-Options': 'DENY' },
  });
}
