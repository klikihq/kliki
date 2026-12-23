'use client';

import type { MessageKey } from '@kliki/i18n';
import {
  contrastRatio,
  fontStacks,
  MIN_CONTRAST,
  textColorOn,
  themeFonts,
  hotspotStyles,
  type Theme,
} from '@kliki/schema';
import { Alert, Button, Field, Input, Select, TrashIcon, UploadIcon } from '@kliki/ui';
import { useRouter } from 'next/navigation';
import { useActionState, useRef, useState } from 'react';
import { addEmbedDomainAction, removeEmbedDomainAction, updateThemeAction } from '@/actions/theme';
import { FormMessage, SubmitButton } from '@/components/form-bits';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';
import { apiErrorMessage } from '@/lib/api-errors';

const HEX = /^#[0-9a-f]{6}$/i;

export function ThemeForm({ workspaceId, theme }: { workspaceId: string; theme: Theme }) {
  const t = useT();
  const [state, action] = useActionState(updateThemeAction, {} as ActionState);
  const [color, setColor] = useState(state.values?.['color'] ?? theme.color);
  const [font, setFont] = useState(theme.font);
  const [radius, setRadius] = useState(String(theme.radius));
  const valid = HEX.test(color);
  const on = valid ? textColorOn(color) : '#000000';
  const ratio = valid ? contrastRatio(on, color) : 0;
  const fieldError = (name: string) =>
    state.fields?.[name] ? t(state.fields[name] as MessageKey) : undefined;

  return (
    <form action={action} className="mt-4 grid gap-6 lg:grid-cols-[1fr_280px]">
      <div className="flex max-w-md flex-col gap-4">
        <input type="hidden" name="workspaceId" value={workspaceId} />
        <Field label={t('theme.color')} hint={t('theme.colorHint')} error={fieldError('color')}>
          {(p) => (
            <div className="flex gap-2">
              <input
                type="color"
                aria-label={t('theme.color')}
                value={valid ? color : '#000000'}
                onChange={(e) => setColor(e.target.value)}
                className="h-11 w-14 shrink-0 cursor-pointer rounded-lg border border-line bg-paper p-1"
              />
              <Input
                {...p}
                name="color"
                value={color}
                onChange={(e) => setColor(e.target.value.trim())}
                maxLength={7}
                required
              />
            </div>
          )}
        </Field>
        {valid ? (
          <p
            className={
              ratio >= MIN_CONTRAST ? 'text-sm text-muted' : 'text-sm font-medium text-danger'
            }
            role="status"
          >
            {t(ratio >= MIN_CONTRAST ? 'theme.contrastOk' : 'theme.contrastLow', {
              ratio: ratio.toFixed(1),
            })}
          </p>
        ) : null}
        <Field label={t('theme.font')} error={fieldError('font')}>
          {(p) => (
            <Select
              {...p}
              name="font"
              value={font}
              onChange={(e) => setFont(e.target.value as Theme['font'])}
            >
              {themeFonts.map((f) => (
                <option key={f} value={f}>
                  {t(`theme.fonts.${f}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('theme.radius')} error={fieldError('radius')}>
          {(p) => (
            <Input
              {...p}
              name="radius"
              type="number"
              min={0}
              max={24}
              value={radius}
              onChange={(e) => setRadius(e.target.value)}
              required
            />
          )}
        </Field>
        <Field label={t('theme.hotspotStyle')} error={fieldError('hotspotStyle')}>
          {(p) => (
            <Select
              {...p}
              name="hotspotStyle"
              defaultValue={state.values?.['hotspotStyle'] ?? theme.hotspotStyle}
            >
              {hotspotStyles.map((s) => (
                <option key={s} value={s}>
                  {t(`hotspotStyles.${s}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <FormMessage state={state} />
        <div>
          <SubmitButton>{t('common.save')}</SubmitButton>
        </div>
      </div>
      <div aria-hidden="true" className="self-start rounded-2xl border border-line bg-surface p-4">
        <p className="text-xs font-medium text-muted">{t('theme.preview')}</p>
        <div
          className="mt-3 border border-line bg-paper p-4 shadow-sm"
          style={{ borderRadius: `${Number(radius) || 0}px`, fontFamily: fontStacks[font] }}
        >
          <p className="text-sm">{t('theme.previewCaption')}</p>
          <span
            className="mt-3 inline-flex h-10 items-center px-4 text-sm font-semibold"
            style={{
              background: valid ? color : '#000',
              color: on,
              borderRadius: `${Math.min(Number(radius) || 0, 20)}px`,
            }}
          >
            {t('theme.previewButton')}
          </span>
        </div>
      </div>
    </form>
  );
}

export function LogoForm({
  workspaceId,
  logo,
}: {
  workspaceId: string;
  logo: { src: string; width: number; height: number } | null;
}) {
  const t = useT();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  async function send(method: 'POST' | 'DELETE', file?: File) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/w/${workspaceId}/logo`, {
        method,
        ...(file
          ? { body: file, headers: { 'Content-Type': file.type || 'application/octet-stream' } }
          : {}),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setError(apiErrorMessage(body.error));
        return;
      }
      router.refresh();
    } catch {
      setError('common.errorOffline');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-6 flex max-w-md flex-col gap-3">
      <p className="text-sm font-medium">{t('theme.logo')}</p>
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logo.src}
          alt={t('theme.logo')}
          className="h-12 w-auto self-start rounded border border-line bg-paper p-1"
        />
      ) : null}
      <p className="text-sm text-muted">{t('theme.logoHint')}</p>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void send('POST', file);
        }}
      />
      <div className="flex gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          <UploadIcon />
          {busy ? t('theme.logoUploading') : t('theme.logoUpload')}
        </Button>
        {logo ? (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void send('DELETE')}>
            <TrashIcon />
            {t('theme.logoRemove')}
          </Button>
        ) : null}
      </div>
      {error ? <Alert tone="error">{t(error)}</Alert> : null}
    </div>
  );
}

export function EmbedDomainsForm({
  workspaceId,
  domains,
}: {
  workspaceId: string;
  domains: string[];
}) {
  const t = useT();
  const [state, action] = useActionState(addEmbedDomainAction, {} as ActionState);
  const [, remove] = useActionState(removeEmbedDomainAction, {} as ActionState);
  const domainError = state.fields?.['domain']
    ? t(state.fields['domain'] as MessageKey)
    : undefined;
  return (
    <div className="mt-4 flex max-w-md flex-col gap-4">
      {domains.length ? (
        <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
          {domains.map((domain) => (
            <li key={domain} className="flex items-center gap-3 px-4 py-2">
              <span className="flex-1 font-mono text-sm">{domain}</span>
              <form action={remove}>
                <input type="hidden" name="workspaceId" value={workspaceId} />
                <input type="hidden" name="domain" value={domain} />
                <SubmitButton variant="ghost" size="sm" aria-label={t('embed.remove', { domain })}>
                  <TrashIcon />
                </SubmitButton>
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">{t('embed.none')}</p>
      )}
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="workspaceId" value={workspaceId} />
        <Field label={t('embed.domainLabel')} hint={t('embed.domainHint')} error={domainError}>
          {(p) => (
            <Input
              {...p}
              name="domain"
              defaultValue={state.ok ? '' : (state.values?.['domain'] ?? '')}
              key={state.ok ? `added-${domains.length}` : 'domain'}
              placeholder="example.com"
              required
            />
          )}
        </Field>
        <FormMessage state={state} />
        <div>
          <SubmitButton variant="secondary">{t('embed.add')}</SubmitButton>
        </div>
      </form>
      <p className="text-sm text-muted">{t('embed.allowedEmails')}</p>
    </div>
  );
}
