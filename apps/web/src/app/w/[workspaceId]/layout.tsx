import { NoAccess } from '@/components/no-access';
import { getT } from '@/lib/i18n';
import { loadWorkspace } from '@/lib/workspace-context';

/** Members only. The (app) and (editor) groups add their own chrome. */
export default async function WorkspaceLayout(props: LayoutProps<'/w/[workspaceId]'>) {
  const { workspaceId } = await props.params;
  const { member } = await loadWorkspace(workspaceId);
  const t = getT();

  if (!member) {
    return (
      <main id="main" className="px-4">
        <NoAccess />
      </main>
    );
  }

  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-ink px-4 py-2 text-paper focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        {t('nav.skipToContent')}
      </a>
      {props.children}
    </>
  );
}
