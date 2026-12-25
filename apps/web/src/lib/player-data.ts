import 'server-only';
import type {
  PlayerData,
  PlayerImage,
  PlayerLabels,
  PlayerMode,
  PlayerSound,
  PlayerTarget,
} from '@kliki/player';
import { pageHash } from '@kliki/player/bundle';
import {
  fontStacks,
  imageAssetIds,
  languageName,
  pageAssetIds,
  textColorOn,
  videoAssetIds,
  voiceAssetIds,
  type DemoContent,
  type Sound,
  type Target,
} from '@kliki/schema';
import { signAssets, signMedia, type SignedImage } from './assets';
import { getT } from './i18n';
import { signPages, type SignedPages } from './page-assets';
import type { WorkspaceTheme } from './theme';

export function playerLabels(): PlayerLabels {
  const t = getT();
  return {
    next: t('player.next'),
    back: t('player.back'),
    restart: t('player.restart'),
    stepOf: t('player.stepOf'),
    fullscreen: t('player.fullscreen'),
    exitFullscreen: t('player.exitFullscreen'),
    pause: t('player.pause'),
    play: t('player.play'),
    endTitle: t('player.endTitle'),
    imageFailed: t('player.imageFailed'),
    retry: t('player.retry'),
    untitledStep: t('player.untitledStep'),
    chapters: t('player.chapters'),
    playClip: t('player.playClip'),
    pauseClip: t('player.pauseClip'),
    replayClip: t('player.replayClip'),
    soundOn: t('player.soundOn'),
    soundOff: t('player.soundOff'),
    captionsOn: t('player.captionsOn'),
    captionsOff: t('player.captionsOff'),
    aiVoice: t('player.aiVoice'),
    spoken: t('player.spoken'),
    language: t('player.language'),
    newTab: t('player.newTab'),
    region: t('player.region'),
    form: t('player.form'),
    optional: t('player.optional'),
    choose: t('player.choose'),
    send: t('player.send'),
    sending: t('player.sending'),
    sent: t('player.sent'),
    sendFailed: t('player.sendFailed'),
    skip: t('player.skip'),
    previewForm: t('player.previewForm'),
    problems: {
      required: t('player.problems.required'),
      email: t('player.problems.email'),
      phone: t('player.problems.phone'),
      choice: t('player.problems.choice'),
      tooLong: t('player.problems.tooLong'),
    },
    ask: t('player.ask'),
    askYes: t('player.askYes'),
    askNo: t('player.askNo'),
  };
}

function toTarget(target: Target | null, mode: PlayerMode): PlayerTarget | null {
  if (target?.to !== 'demo') return target;
  // A downloaded file can't reach other demos, and mustn't say where this server is.
  if (mode === 'file') return { to: 'end' };
  return { to: 'url', here: true, url: `/${mode === 'embed' ? 'embed' : 'd'}/${target.demo}` };
}

function soundOf(sound: Sound, media: Map<string, string>, aiSounds: Set<string>): PlayerSound {
  return {
    src: media.get(sound.assetId) ?? '',
    seconds: sound.seconds,
    ...(sound.cues.length ? { cues: sound.cues } : {}),
    ...(aiSounds.has(sound.assetId) ? { ai: true } : {}),
  };
}

/**
 * Turns demo content into what the player shows, given resolved images.
 * Downloaded files have nowhere to send answers, so their forms are left out.
 */
export function toPlayerData(
  content: DemoContent,
  theme: WorkspaceTheme,
  images: Map<string, PlayerImage>,
  logo: PlayerImage | null,
  mode: PlayerMode,
  values: Record<string, string> = {},
  /** Addresses of recordings and clips. */
  media: Map<string, string> = new Map(),
  saved: SignedPages = { pages: new Map(), files: {} },
  /** Which of the recordings were made by AI. */
  aiSounds: Set<string> = new Set(),
): PlayerData {
  const withForms = mode !== 'file';
  return {
    title: content.title,
    steps: content.steps.flatMap((step) => {
      const image = step.assetId ? (images.get(step.assetId) ?? null) : null;
      const page = step.page ? saved.pages.get(step.page.assetId) : undefined;
      if (!image && !page && step.kind !== 'chapter') return [];
      return [
        {
          id: step.id,
          kind: step.kind,
          image,
          ...(step.page && page
            ? {
                page: {
                  ...page,
                  ...(step.page.edits.length ? { edits: step.page.edits } : {}),
                  links: step.page.links.map((l) => ({
                    k: l.k,
                    target: toTarget(l.target, mode)!,
                  })),
                  guide: step.page.guide,
                },
              }
            : {}),
          heading: step.heading,
          next: toTarget(step.next, mode),
          choices: step.choices.map((c) => ({ ...c, target: toTarget(c.target, mode) })),
          voice: step.voice
            ? {
                ...soundOf(step.voice, media, aiSounds),
                text: step.voice.text,
                ...(Object.keys(step.voice.langs).length
                  ? {
                      langs: Object.fromEntries(
                        Object.entries(step.voice.langs).map(([lang, sound]) => [
                          lang,
                          soundOf(sound, media, aiSounds),
                        ]),
                      ),
                    }
                  : {}),
              }
            : null,
          ...(step.video && image
            ? {
                video: {
                  src: media.get(step.video.assetId) ?? '',
                  seconds: step.video.seconds,
                  sound: step.video.sound,
                  text: step.video.text,
                },
              }
            : {}),
          caption: step.caption,
          hotspot: step.hotspot
            ? { ...step.hotspot, style: step.hotspot.style ?? theme.hotspotStyle }
            : null,
          buttonText: step.buttonText,
          form: withForms ? step.form : null,
        },
      ];
    }),
    end: withForms ? content.end : { ...content.end, form: null },
    ...(Object.keys(saved.files).length ? { files: saved.files } : {}),
    ...(saved.pages.size ? { pageScript: { src: `/player/page.${pageHash}.js` } } : {}),
    variables: Object.fromEntries(
      content.variables.map((v) => [v.name, values[v.name] || v.fallback]),
    ),
    settings: content.settings,
    ...(content.translations.length
      ? {
          languages: [
            { code: content.language, name: languageName(content.language), texts: {} },
            ...content.translations.map((l) => ({
              code: l.lang,
              name: languageName(l.lang),
              texts: Object.fromEntries(Object.entries(l.texts).map(([k, v]) => [k, v.text])),
            })),
          ],
        }
      : {}),
    theme: {
      color: theme.color,
      textOnColor: textColorOn(theme.color),
      font: fontStacks[theme.font],
      radius: theme.radius,
      logo,
    },
    labels: playerLabels(),
    mode,
  };
}

/** Player data with short-lived image links, for pages served by this server. */
export async function signedPlayerData(
  content: DemoContent,
  workspaceId: string,
  theme: WorkspaceTheme,
  mode: PlayerMode,
  expiresInSeconds: number,
  values: Record<string, string> = {},
): Promise<PlayerData> {
  const ids = [...imageAssetIds(content), ...(theme.logoAssetId ? [theme.logoAssetId] : [])];
  const [signed, media, pages] = await Promise.all([
    signAssets(workspaceId, ids, expiresInSeconds),
    signMedia(
      workspaceId,
      [...voiceAssetIds(content), ...videoAssetIds(content)],
      expiresInSeconds,
    ),
    signPages(workspaceId, pageAssetIds(content), expiresInSeconds),
  ]);
  const byId = new Map<string, SignedImage>(signed.map((s) => [s.id, s]));
  const logo = theme.logoAssetId ? (byId.get(theme.logoAssetId) ?? null) : null;
  return toPlayerData(
    content,
    theme,
    byId,
    logo,
    mode,
    values,
    new Map(media.map((a) => [a.id, a.src])),
    {
      ...pages,
      // Pictures put in place of others, in the editor's own preview.
      files: {
        ...pages.files,
        ...Object.fromEntries(
          content.steps.flatMap((s) =>
            (s.page?.edits ?? []).flatMap((e) =>
              e.type === 'image' ? [[e.assetId, byId.get(e.assetId)?.src ?? '']] : [],
            ),
          ),
        ),
      },
    },
    new Set(media.filter((a) => a.ai).map((a) => a.id)),
  );
}
