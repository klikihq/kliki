import { Section } from '@kliki/ui';
import type { Metadata } from 'next';
import { PUBLIC_LINK_SECONDS, signAssets } from '@/lib/assets';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { themeFor } from '@/lib/theme';
import { loadWorkspace } from '@/lib/workspace-context';
import { LogoForm, ThemeForm } from '../theme-forms';

export const metadata: Metadata = { title: 'Demo appearance' };

export default async function Page(props: PageProps<'/w/[workspaceId]/settings/look'>) {
  const { workspaceId } = await props.params;
  const { member } = await loadWorkspace(workspaceId);
  if (!member || !can(member.role, 'theme.manage')) return null; // The layout says why.
  const t = getT();
  const { logoAssetId, ...theme } = await themeFor(workspaceId);
  const [logo] = logoAssetId
    ? await signAssets(workspaceId, [logoAssetId], PUBLIC_LINK_SECONDS)
    : [];
  return (
    <Section title={t('theme.title')} intro={t('theme.intro')}>
      <ThemeForm workspaceId={workspaceId} theme={theme} />
      <LogoForm workspaceId={workspaceId} logo={logo ?? null} />
    </Section>
  );
}
