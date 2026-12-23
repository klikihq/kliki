import 'server-only';
import { db } from '@kliki/db';
import { defaultTheme, EmbedDomain, Theme, type Theme as ThemeValue } from '@kliki/schema';
import { audit } from './audit';
import { requireAccess, WorkspaceError } from './workspaces';

export type WorkspaceTheme = ThemeValue & { logoAssetId: string | null };

/** The workspace's theme, or the default one. Not permission-checked: callers have already checked. */
export async function themeFor(workspaceId: string): Promise<WorkspaceTheme> {
  const row = await db.theme.findUnique({ where: { workspaceId } });
  if (!row) return { ...defaultTheme, logoAssetId: null };
  const parsed = Theme.safeParse(row);
  return { ...(parsed.success ? parsed.data : defaultTheme), logoAssetId: row.logoAssetId };
}

export async function getTheme(actorId: string, workspaceId: string) {
  await requireAccess(workspaceId, actorId, 'demos.view');
  return themeFor(workspaceId);
}

export async function updateTheme(actorId: string, workspaceId: string, theme: ThemeValue) {
  await requireAccess(workspaceId, actorId, 'theme.manage');
  await db.$transaction(async (tx) => {
    await tx.theme.upsert({
      where: { workspaceId },
      create: { workspaceId, ...theme },
      update: theme,
    });
    await audit(tx, { action: 'theme.update', actorId, workspaceId });
  });
}

export async function setThemeLogo(actorId: string, workspaceId: string, assetId: string | null) {
  await requireAccess(workspaceId, actorId, 'theme.manage');
  if (assetId) {
    const asset = await db.asset.findFirst({ where: { id: assetId, workspaceId } });
    if (!asset) throw new WorkspaceError('not_found');
  }
  await db.$transaction(async (tx) => {
    await tx.theme.upsert({
      where: { workspaceId },
      create: { workspaceId, ...defaultTheme, logoAssetId: assetId },
      update: { logoAssetId: assetId },
    });
    await audit(tx, {
      action: 'theme.update',
      actorId,
      workspaceId,
      metadata: { logo: assetId ? 'set' : 'removed' },
    });
  });
}

// ---------------------------------------------------------------------------
// Sites allowed to embed demos
// ---------------------------------------------------------------------------

export async function listEmbedDomains(workspaceId: string): Promise<string[]> {
  const rows = await db.allowedDomain.findMany({
    where: { workspaceId },
    orderBy: { domain: 'asc' },
  });
  return rows.map((r) => r.domain);
}

export async function addEmbedDomain(actorId: string, workspaceId: string, input: string) {
  await requireAccess(workspaceId, actorId, 'embed.manage');
  const domain = EmbedDomain.parse(input);
  await db.$transaction(async (tx) => {
    await tx.allowedDomain.upsert({
      where: { workspaceId_domain: { workspaceId, domain } },
      create: { workspaceId, domain },
      update: {},
    });
    await audit(tx, { action: 'embed.domains', actorId, workspaceId, metadata: { added: domain } });
  });
  return domain;
}

export async function removeEmbedDomain(actorId: string, workspaceId: string, domain: string) {
  await requireAccess(workspaceId, actorId, 'embed.manage');
  await db.$transaction(async (tx) => {
    await tx.allowedDomain.deleteMany({ where: { workspaceId, domain } });
    await audit(tx, {
      action: 'embed.domains',
      actorId,
      workspaceId,
      metadata: { removed: domain },
    });
  });
}

/**
 * The frame-ancestors value for a workspace's embeds: any site when no
 * domains are listed, otherwise only those. Domains are written without a
 * scheme, so browsers accept them only over this server's own scheme or
 * https (an https server is never framed by a plain http page).
 */
export function frameAncestors(domains: string[]): string {
  if (!domains.length) return '*';
  return ["'self'", ...domains].join(' ');
}
