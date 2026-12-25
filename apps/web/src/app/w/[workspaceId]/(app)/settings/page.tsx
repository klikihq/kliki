import { Alert } from '@kliki/ui';
import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { loadWorkspace } from '@/lib/workspace-context';
import { PUBLIC_LINK_SECONDS, signAssets } from '@/lib/assets';
import { listEmbedDomains, themeFor } from '@/lib/theme';
import { getPrivacy } from '@/lib/people';
import { getAiSettings } from '@/lib/ai';
import { listWebhooks } from '@/lib/webhooks';
import { getSpeechSettings } from '@/lib/speech';
import { zanooResults } from '@/lib/zanoo-connection';
import { AiForm } from './ai-form';
import { SpeechForm } from './speech-form';
import { DeleteWorkspaceForm, RenameForm } from './forms';
import { PrivacyForm, Webhooks } from './analytics-forms';
import { EmbedDomainsForm, LogoForm, ThemeForm } from './theme-forms';

export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage(props: PageProps<'/w/[workspaceId]/settings'>) {
  const { workspaceId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null;
  if (!can(member.role, 'workspace.rename')) return <NoAccess />;
  const t = getT();
  const { logoAssetId, ...theme } = await themeFor(workspaceId);
  const [logo] = logoAssetId
    ? await signAssets(workspaceId, [logoAssetId], PUBLIC_LINK_SECONDS)
    : [];
  const { zanoo } = await props.searchParams;
  const zanooResult = zanooResults.find((r) => r === zanoo);
  const domains = await listEmbedDomains(workspaceId);
  const hooks = can(member.role, 'webhooks.manage') ? await listWebhooks(user.id, workspaceId) : [];

  return (
    <div className="flex flex-col gap-12">
      <section aria-labelledby="general-title">
        <h1 className="text-3xl font-semibold tracking-tight">{t('settings.title')}</h1>
        <h2 id="general-title" className="mt-8 text-xl font-semibold">
          {t('settings.general')}
        </h2>
        <RenameForm workspaceId={workspaceId} name={member.workspace.name} />
      </section>
      {can(member.role, 'theme.manage') ? (
        <section aria-labelledby="theme-title">
          <h2 id="theme-title" className="text-xl font-semibold">
            {t('theme.title')}
          </h2>
          <p className="mt-1 text-muted">{t('theme.intro')}</p>
          <ThemeForm workspaceId={workspaceId} theme={theme} />
          <LogoForm workspaceId={workspaceId} logo={logo ?? null} />
        </section>
      ) : null}
      {can(member.role, 'embed.manage') ? (
        <section aria-labelledby="embedding-title" id="embedding" className="scroll-mt-8">
          <h2 id="embedding-title" className="text-xl font-semibold">
            {t('embed.settingsTitle')}
          </h2>
          <p className="mt-1 text-muted">{t('embed.settingsIntro')}</p>
          <EmbedDomainsForm workspaceId={workspaceId} domains={domains} />
        </section>
      ) : null}
      {can(member.role, 'privacy.manage') ? (
        <section aria-labelledby="privacy-title" id="privacy" className="scroll-mt-8">
          <h2 id="privacy-title" className="text-xl font-semibold">
            {t('privacy.title')}
          </h2>
          <p className="mt-1 text-muted">{t('privacy.intro')}</p>
          <PrivacyForm workspaceId={workspaceId} privacy={await getPrivacy(user.id, workspaceId)} />
        </section>
      ) : null}
      {can(member.role, 'webhooks.manage') ? (
        <section aria-labelledby="webhooks-title" id="webhooks" className="scroll-mt-8">
          <h2 id="webhooks-title" className="text-xl font-semibold">
            {t('webhooks.title')}
          </h2>
          <p className="mt-1 text-muted">{t('webhooks.intro')}</p>
          {zanooResult && (zanooResult !== 'connected' || hooks.some((h) => h.kind === 'zanoo')) ? (
            <Alert tone={zanooResult === 'connected' ? 'success' : 'error'} className="mt-4">
              {t(`zanoo.${zanooResult}`)}
            </Alert>
          ) : null}
          <Webhooks workspaceId={workspaceId} hooks={hooks} />
        </section>
      ) : null}
      {can(member.role, 'ai.manage') ? (
        <section aria-labelledby="ai-title" id="ai" className="scroll-mt-8">
          <h2 id="ai-title" className="text-xl font-semibold">
            {t('ai.title')}
          </h2>
          <p className="mt-1 text-muted">{t('ai.intro')}</p>
          <AiForm workspaceId={workspaceId} {...await getAiSettings(user.id, workspaceId)} />
        </section>
      ) : null}
      {can(member.role, 'speech.manage') ? (
        <section aria-labelledby="speech-title" id="speech" className="scroll-mt-8">
          <h2 id="speech-title" className="text-xl font-semibold">
            {t('speech.title')}
          </h2>
          <p className="mt-1 text-muted">{t('speech.intro')}</p>
          <SpeechForm
            workspaceId={workspaceId}
            {...await getSpeechSettings(user.id, workspaceId)}
          />
        </section>
      ) : null}
      {can(member.role, 'workspace.delete') ? (
        <section
          aria-labelledby="danger-title"
          className="rounded-2xl border border-danger/30 p-4 sm:p-6"
        >
          <h2 id="danger-title" className="text-xl font-semibold">
            {t('settings.dangerTitle')}
          </h2>
          <p className="mt-2 text-muted">{t('settings.dangerBody')}</p>
          <DeleteWorkspaceForm workspaceId={workspaceId} name={member.workspace.name} />
        </section>
      ) : null}
    </div>
  );
}
