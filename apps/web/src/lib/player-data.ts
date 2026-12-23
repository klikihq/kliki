import 'server-only';
import type { PlayerData, PlayerImage, PlayerLabels, PlayerMode } from '@kliki/player';
import { fontStacks, textColorOn, type DemoContent } from '@kliki/schema';
import { signAssets, type SignedImage } from './assets';
import { getT } from './i18n';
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
): PlayerData {
  const withForms = mode !== 'file';
  return {
    title: content.title,
    steps: content.steps.flatMap((step) => {
      const image = images.get(step.assetId);
      if (!image) return [];
      return [
        {
          id: step.id,
          image,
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
    variables: Object.fromEntries(
      content.variables.map((v) => [v.name, values[v.name] || v.fallback]),
    ),
    settings: content.settings,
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
  const ids = [
    ...content.steps.map((s) => s.assetId),
    ...(theme.logoAssetId ? [theme.logoAssetId] : []),
  ];
  const signed = await signAssets(workspaceId, ids, expiresInSeconds);
  const byId = new Map<string, SignedImage>(signed.map((s) => [s.id, s]));
  const logo = theme.logoAssetId ? (byId.get(theme.logoAssetId) ?? null) : null;
  return toPlayerData(content, theme, byId, logo, mode, values);
}
