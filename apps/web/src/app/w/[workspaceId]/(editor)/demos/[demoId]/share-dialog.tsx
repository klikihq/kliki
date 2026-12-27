'use client';

import type { MessageKey } from '@kliki/i18n';
import { DEMO_PASSWORD_MAX, type Variable } from '@kliki/schema';
import {
  Alert,
  Button,
  buttonVariants,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from '@kliki/ui';
import Link from 'next/link';
import { useActionState, useState } from 'react';
import { publishDemoAction, unpublishDemoAction, updateSharingAction } from '@/actions/demos';
import { FormMessage, SubmitButton, useFieldError } from '@/components/form-bits';
import { CopyField } from '@/components/copy-field';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';
import { DownloadSection } from './exports/section';
import { TrackedLinks } from './tracked-links';

export type Sharing = {
  published: boolean;
  liveVersion: number | null;
  changed: boolean;
  visibility: 'unlisted' | 'public';
  hasPassword: boolean;
  allowedEmails: string[];
  /** False when the server can't send the codes. */
  canEmail: boolean;
  /** ISO time, or null for never. */
  expiresAt: string | null;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  demoId: string;
  publicId: string;
  appUrl: string;
  workspaceId: string;
  title: string;
  sharing: Sharing;
  changed: boolean;
  onPublished: () => void;
  canPublish: boolean;
  canManageEmbed: boolean;
  embedDomains: string[];
  flush: () => Promise<boolean>;
  variables: Variable[];
  /** The original first. */
  languages: string[];
  hasForms: boolean;
  /** Things to check in the way through the demo. */
  problems: number;
  leadsToDemos: boolean;
  onOpenMap: () => void;
  canDeletePeople: boolean;
};

export function ShareDialog(props: Props) {
  const t = useT();
  const [published, setPublished] = useState(props.sharing.published);
  const [liveVersion, setLiveVersion] = useState(props.sharing.liveVersion);
  const [busy, setBusy] = useState<'publish' | 'unpublish' | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [message, setMessage] = useState<MessageKey | null>(null);
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);
  const link = `${props.appUrl}/d/${props.publicId}`;
  const [tab, setTab] = useState('link');
  const live = props.canPublish && published;
  const tabs = live
    ? (['link', 'embed', 'tracked', 'download'] as const)
    : (['link', 'download'] as const);
  const shown = tabs.some((name) => name === tab) ? tab : 'link';

  async function publish() {
    setBusy('publish');
    setError(null);
    setMessage(null);
    try {
      if (!(await props.flush())) {
        setError('share.saveFirst');
        return;
      }
      const result = await publishDemoAction(props.demoId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setPublished(true);
      setLiveVersion(result.value.number);
      props.onPublished();
      setMessage(published ? 'share.updated' : 'share.published');
    } finally {
      setBusy(null);
    }
  }

  async function unpublish() {
    setBusy('unpublish');
    setError(null);
    try {
      const result = await unpublishDemoAction(props.demoId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setPublished(false);
      setLiveVersion(null);
      setConfirmUnpublish(false);
      setMessage('share.unpublished');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        title={t('share.title')}
        description={props.title || t('editor.untitled')}
        closeLabel={t('common.close')}
        size="lg"
      >
        <div className="flex flex-col gap-6">
          {error ? <Alert tone="error">{t(error)}</Alert> : null}
          {message ? <Alert tone="success">{t(message)}</Alert> : null}

          {props.canPublish && props.problems ? (
            <Alert tone="info" className="flex flex-wrap items-center gap-3">
              <span className="flex-1">{t('share.checkPath', { count: props.problems })}</span>
              <Button variant="secondary" size="sm" onClick={props.onOpenMap}>
                {t('share.openMap')}
              </Button>
            </Alert>
          ) : null}
          <Tabs value={shown} onValueChange={setTab} className="flex flex-col gap-5">
            <TabsList aria-label={t('share.shareTabs')} className="self-start max-sm:self-stretch">
              {tabs.map((name) => (
                <TabsTrigger key={name} value={name}>
                  {t(`share.tabs.${name}`)}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="link" className="flex flex-col gap-6">
              {!props.canPublish ? (
                <p className="text-muted">{t('share.noPermission')}</p>
              ) : !published ? (
                <section className="flex flex-col items-start gap-3">
                  <p>{t('share.notPublished')}</p>
                  <Button onClick={publish} disabled={busy !== null}>
                    {busy === 'publish' ? t('common.working') : t('share.publish')}
                  </Button>
                </section>
              ) : (
                <section className="flex flex-col gap-3">
                  <CopyField label={t('share.link')} value={link} />
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <span className="text-muted">{t('share.live', { n: liveVersion ?? 0 })}</span>
                    {props.changed ? (
                      <span className="font-medium">{t('share.changed')}</span>
                    ) : null}
                    <span className="ml-auto flex gap-2">
                      <a
                        href={link}
                        target="_blank"
                        rel="noopener"
                        className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                      >
                        {t('share.open')}
                      </a>
                      <Button
                        size="sm"
                        onClick={publish}
                        disabled={busy !== null || !props.changed}
                      >
                        {busy === 'publish' ? t('common.working') : t('share.update')}
                      </Button>
                    </span>
                  </div>
                </section>
              )}

              {live ? <SharingForm demoId={props.demoId} sharing={props.sharing} /> : null}
              {live ? (
                <section className="flex flex-col items-start gap-2 border-t border-line pt-4">
                  <h3 className="font-semibold">{t('share.unpublishTitle')}</h3>
                  <p className="text-sm text-muted">{t('share.unpublishBody')}</p>
                  {confirmUnpublish ? (
                    <div className="flex gap-2">
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={unpublish}
                        disabled={busy !== null}
                      >
                        {busy === 'unpublish' ? t('common.working') : t('share.unpublishConfirm')}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setConfirmUnpublish(false)}
                      >
                        {t('common.cancel')}
                      </Button>
                    </div>
                  ) : (
                    <Button variant="secondary" size="sm" onClick={() => setConfirmUnpublish(true)}>
                      {t('share.unpublish')}
                    </Button>
                  )}
                </section>
              ) : null}
            </TabsContent>
            {live ? (
              <>
                <TabsContent value="embed">
                  <EmbedCodes
                    appUrl={props.appUrl}
                    publicId={props.publicId}
                    title={props.title}
                    domains={props.embedDomains}
                    manageHref={
                      props.canManageEmbed ? `/w/${props.workspaceId}/settings/embedding` : null
                    }
                  />
                </TabsContent>
                <TabsContent value="tracked">
                  <TrackedLinks
                    demoId={props.demoId}
                    link={link}
                    variables={props.variables}
                    canDeletePeople={props.canDeletePeople}
                  />
                </TabsContent>
              </>
            ) : null}
            <TabsContent value="download">
              <DownloadSection
                demoId={props.demoId}
                workspaceId={props.workspaceId}
                title={props.title}
                flush={props.flush}
                hasForms={props.hasForms}
                leadsToDemos={props.leadsToDemos}
                languages={props.languages}
              />
            </TabsContent>
          </Tabs>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function toDateInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function SharingForm({ demoId, sharing }: { demoId: string; sharing: Sharing }) {
  const t = useT();
  const [state, action] = useActionState(updateSharingAction, {} as ActionState);
  const error = useFieldError(state);
  const [date, setDate] = useState(toDateInput(sharing.expiresAt));
  const [hasPassword, setHasPassword] = useState(sharing.hasPassword);
  // The link stops working at the end of the chosen day, in the editor's own time zone.
  const expiresAt = date ? new Date(`${date}T23:59:59`).toISOString() : '';

  return (
    <section className="border-t border-line pt-5">
      <h3 className="mb-4 font-semibold">{t('share.settings')}</h3>
      <form
        action={action}
        onSubmit={(e) => {
          const form = new FormData(e.currentTarget);
          if (form.get('removePassword') === 'on') setHasPassword(false);
          else if (String(form.get('password') ?? '').length >= 4) setHasPassword(true);
        }}
        className="flex flex-col gap-4"
      >
        <input type="hidden" name="demoId" value={demoId} />
        <input type="hidden" name="expiresAt" value={expiresAt} />
        <Field label={t('share.visibility')} error={error('visibility')}>
          {(p) => (
            <Select
              {...p}
              name="visibility"
              defaultValue={state.values?.['visibility'] ?? sharing.visibility}
            >
              <option value="unlisted">{t('share.unlisted')}</option>
              <option value="public">{t('share.public')}</option>
            </Select>
          )}
        </Field>
        <Field
          label={t('share.password')}
          hint={hasPassword ? t('share.passwordKeep') : t('share.passwordHint')}
          error={
            state.fields?.['password']
              ? t(state.fields['password'] as MessageKey, { min: 4, max: DEMO_PASSWORD_MAX })
              : undefined
          }
        >
          {(p) => (
            <Input
              {...p}
              name="password"
              type="password"
              autoComplete="new-password"
              maxLength={DEMO_PASSWORD_MAX}
            />
          )}
        </Field>
        {hasPassword ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="removePassword" className="size-4" />
            {t('share.removePassword')}
          </label>
        ) : null}
        <Field label={t('share.expires')} hint={t('share.expiresHint')} error={error('expiresAt')}>
          {(p) => (
            <Input {...p} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          )}
        </Field>
        {sharing.canEmail || sharing.allowedEmails.length ? (
          <Field
            label={t('share.allowedEmails')}
            hint={t('share.allowedEmailsHint')}
            error={error('allowedEmails')}
          >
            {(p) => (
              <Textarea
                {...p}
                name="allowedEmails"
                rows={3}
                defaultValue={state.values?.['allowedEmails'] ?? sharing.allowedEmails.join('\n')}
              />
            )}
          </Field>
        ) : null}
        {sharing.canEmail ? null : (
          <p className="text-sm text-muted">{t('share.allowedEmailsOff')}</p>
        )}
        <FormMessage state={state} />
        <div>
          <SubmitButton size="sm">{t('share.saveSettings')}</SubmitButton>
        </div>
      </form>
    </section>
  );
}

const platforms = ['html', 'react', 'wordpress', 'shopify', 'webflow'] as const;
const kinds = ['inline', 'popup', 'button'] as const;

function EmbedCodes({
  appUrl,
  publicId,
  title,
  domains,
  manageHref,
}: {
  appUrl: string;
  publicId: string;
  title: string;
  domains: string[];
  manageHref: string | null;
}) {
  const t = useT();
  const [kind, setKind] = useState<(typeof kinds)[number]>('inline');
  const [platform, setPlatform] = useState<(typeof platforms)[number]>('html');
  const src = `${appUrl}/embed/${publicId}`;
  const script = `<script src="${appUrl}/embed.js" async></script>`;
  const safeTitle = (title || t('editor.untitled')).replace(/[<>"&]/g, '');
  const label = t('share.embedButtonLabel');

  const html = {
    inline: `${script}\n<div data-demo-inline="${src}" data-title="${safeTitle}"></div>`,
    popup: `${script}\n<button type="button" data-demo-popup="${src}" data-title="${safeTitle}">${label}</button>`,
    button: `${script}\n<div data-demo-button="${src}" data-label="${label}" data-title="${safeTitle}"></div>`,
  }[kind];

  const react =
    kind === 'inline'
      ? `<iframe\n  src="${src}"\n  title="${safeTitle}"\n  allow="fullscreen"\n  loading="lazy"\n  style={{ width: '100%', aspectRatio: '16 / 10', border: 0 }}\n/>`
      : `import { useEffect } from 'react';\n\nexport function DemoLauncher() {\n  useEffect(() => {\n    const s = document.createElement('script');\n    s.src = '${appUrl}/embed.js';\n    s.async = true;\n    document.body.appendChild(s);\n  }, []);\n  return ${
          kind === 'popup'
            ? `<button type="button" data-demo-popup="${src}">${label}</button>`
            : `<div data-demo-button="${src}" data-label="${label}" />`
        };\n}`;

  const code = platform === 'react' ? react : html;
  const where: Record<(typeof platforms)[number], MessageKey> = {
    html: 'embed.whereHtml',
    react: 'embed.whereReact',
    wordpress: 'embed.whereWordpress',
    shopify: 'embed.whereShopify',
    webflow: 'embed.whereWebflow',
  };

  return (
    <section className="flex flex-col gap-3">
      <h3 className="font-semibold">{t('embed.title')}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('embed.kind')}>
          {(p) => (
            <Select {...p} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {t(`embed.kinds.${k}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('embed.platform')}>
          {(p) => (
            <Select
              {...p}
              value={platform}
              onChange={(e) => setPlatform(e.target.value as typeof platform)}
            >
              {platforms.map((k) => (
                <option key={k} value={k}>
                  {t(`embed.platforms.${k}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <p className="text-sm text-muted">{t(where[platform])}</p>
      <CopyField label={t('embed.code')} value={code} multiline />
      <p className="text-sm text-muted">
        {domains.length
          ? t('embed.restricted', { domains: domains.join(', ') })
          : t('embed.anywhere')}{' '}
        {manageHref ? (
          <Link href={manageHref} className="underline">
            {t('embed.manage')}
          </Link>
        ) : null}
      </p>
    </section>
  );
}
