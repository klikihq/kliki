import { getEnv } from '@/env';
import { EDITOR_LINK_SECONDS } from '@/lib/assets';
import { getDraft } from '@/lib/demos';
import { getAuth } from '@/lib/auth';
import { getT } from '@/lib/i18n';
import { signedPlayerData } from '@/lib/player-data';
import { htmlResponse, messagePage, playerCsp, playerPage } from '@/lib/player-page';
import { themeFor } from '@/lib/theme';
import { WorkspaceError } from '@/lib/workspaces';

/** Plays the unpublished draft, for members of the workspace only. */
export async function GET(
  request: Request,
  context: RouteContext<'/w/[workspaceId]/demos/[demoId]/preview'>,
) {
  const { workspaceId, demoId } = await context.params;
  const t = getT();
  const csp = playerCsp("'self'");
  const session = await getAuth().api.getSession({ headers: request.headers });
  // Behind Docker or a proxy, request.url is the internal address; visitors need the public one.
  if (!session)
    return Response.redirect(
      new URL(
        `/sign-in?next=${encodeURIComponent(new URL(request.url).pathname)}`,
        getEnv().APP_URL,
      ),
      303,
    );
  try {
    const { demo, content } = await getDraft(session.user.id, demoId);
    if (demo.workspaceId !== workspaceId) throw new WorkspaceError('not_found');
    const theme = await themeFor(demo.workspaceId);
    const data = await signedPlayerData(
      content,
      demo.workspaceId,
      theme,
      'preview',
      EDITOR_LINK_SECONDS,
    );
    return htmlResponse(playerPage(data, { index: false }, t('publicDemo.previewBanner')), {
      csp: playerCsp("'self'", { sends: false, pages: data.steps.some((s) => s.page) }),
      headers: { 'X-Frame-Options': 'SAMEORIGIN' },
    });
  } catch (error) {
    if (!(error instanceof WorkspaceError)) throw error;
    return htmlResponse(messagePage(t('errors.notFoundTitle'), t('errors.notFoundBody')), {
      status: 404,
      csp,
    });
  }
}
