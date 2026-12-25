'use client';

import { Logo } from '@kliki/brand/react';
import {
  AssistantIcon,
  CheckIcon,
  cn,
  DemosIcon,
  KeyIcon,
  LeadsIcon,
  MembersIcon,
  Menu,
  MenuContent,
  MenuIcon,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
  MicIcon,
  MoreIcon,
  PagesIcon,
  PlusIcon,
  RecordIcon,
  SettingsIcon,
  SignOutIcon,
  SwitchIcon,
} from '@kliki/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { authClient } from '@/lib/auth-client';
import { useT } from './i18n';

export type ShellProps = {
  current: { id: string; name: string };
  workspaces: { id: string; name: string }[];
  user: { name: string; email: string };
  showLeads: boolean;
  showSettings: boolean;
  showApi: boolean;
};

/** The side menu on a computer; a bar at the top and one at the bottom on a phone. */
export function AppShell({ children, ...props }: ShellProps & { children: ReactNode }) {
  const t = useT();
  const pathname = usePathname();
  const { current, showLeads, showSettings, showApi } = props;
  const base = `/w/${current.id}`;
  const demos = { href: base, label: t('nav.home'), Icon: DemosIcon };
  const pages = { href: `${base}/pages`, label: t('nav.pages'), Icon: PagesIcon };
  const leads = { href: `${base}/leads`, label: t('nav.leads'), Icon: LeadsIcon };
  const groups = [
    {
      name: t('nav.groups.work'),
      links: [
        demos,
        pages,
        ...(showLeads
          ? [leads, { href: `${base}/assistant`, label: t('nav.assistant'), Icon: AssistantIcon }]
          : []),
      ],
    },
    {
      name: t('nav.groups.tools'),
      links: [
        { href: '/recorders', label: t('nav.recorder'), Icon: RecordIcon },
        { href: `${base}/voices`, label: t('nav.voices'), Icon: MicIcon },
        ...(showApi ? [{ href: `${base}/api`, label: t('nav.api'), Icon: KeyIcon }] : []),
      ],
    },
    {
      name: t('nav.groups.team'),
      links: [
        { href: `${base}/members`, label: t('nav.members'), Icon: MembersIcon },
        ...(showSettings
          ? [{ href: `${base}/settings`, label: t('nav.settings'), Icon: SettingsIcon }]
          : []),
      ],
    },
  ];
  const active = (href: string) =>
    href === base
      ? pathname === base || /^\/w\/[^/]+\/(demos|record)(\/|$)/.test(pathname)
      : pathname === href || pathname.startsWith(`${href}/`);
  const bottom = [demos, pages, ...(showLeads ? [leads] : [])];
  const rest = groups
    .map((g) => ({ ...g, links: g.links.filter((l) => !bottom.some((b) => b.href === l.href)) }))
    .filter((g) => g.links.length);

  return (
    <div className="min-h-dvh lg:flex">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-5 overflow-y-auto border-r border-line bg-surface p-3 lg:flex">
        <WorkspaceMenu {...props} />
        <nav aria-label={current.name} className="flex flex-col gap-5">
          {groups.map((group) => (
            <div key={group.name}>
              <p className="px-2.5 pb-1.5 text-xs font-medium text-muted">{group.name}</p>
              <ul className="flex flex-col gap-0.5">
                {group.links.map(({ href, label, Icon }) => (
                  <li key={href}>
                    <Link
                      href={href}
                      aria-current={active(href) ? 'page' : undefined}
                      className={cn(
                        'flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium pointer-coarse:min-h-11',
                        active(href) ? 'bg-ink/7 font-semibold' : 'hover:bg-ink/4',
                      )}
                    >
                      <Icon />
                      <span className="min-w-0 flex-1">{label}</span>
                      {active(href) ? <span className="size-2 rounded-full bg-accent" /> : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="mt-auto">
          <AccountMenu user={props.user} />
        </div>
      </aside>

      <header className="flex items-center justify-between gap-2 border-b border-line bg-paper px-2 py-1.5 lg:hidden">
        <div className="min-w-0">
          <WorkspaceMenu {...props} />
        </div>
        <AccountMenu user={props.user} small />
      </header>

      <main id="main" className="min-w-0 flex-1 px-4 pt-6 pb-28 sm:px-8 lg:px-10 lg:pt-8 lg:pb-12">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>

      <nav
        aria-label={current.name}
        className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {bottom.map(({ href, label, Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={active(href) ? 'page' : undefined}
            className={cn(tab, active(href) ? 'font-semibold text-ink' : 'text-muted')}
          >
            <Icon size={20} />
            {label}
          </Link>
        ))}
        <Menu>
          <MenuTrigger className={cn(tab, 'text-muted')}>
            <MenuIcon size={20} />
            {t('nav.more')}
          </MenuTrigger>
          <MenuContent align="end" className="max-h-[70dvh] min-w-64 overflow-y-auto">
            {rest.map((group, i) => (
              <div key={group.name}>
                {i ? <MenuSeparator /> : null}
                <MenuLabel>{group.name}</MenuLabel>
                {group.links.map(({ href, label, Icon }) => (
                  <MenuItem key={href} asChild>
                    <Link href={href} aria-current={active(href) ? 'page' : undefined}>
                      <Icon />
                      {label}
                    </Link>
                  </MenuItem>
                ))}
              </div>
            ))}
          </MenuContent>
        </Menu>
      </nav>
    </div>
  );
}

const tab =
  'flex min-h-15 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-xs font-medium';

function WorkspaceMenu({ current, workspaces }: ShellProps) {
  const t = useT();
  const router = useRouter();
  return (
    <Menu>
      <MenuTrigger className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left hover:bg-ink/4">
        <Logo variant="icon" className="h-8 shrink-0" pulseOnClick={false} />
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{current.name}</span>
        <SwitchIcon className="text-muted" />
        <span className="sr-only">{t('nav.switchWorkspace')}</span>
      </MenuTrigger>
      <MenuContent align="start">
        <MenuLabel>{t('nav.switchWorkspace')}</MenuLabel>
        {workspaces.map((w) => (
          <MenuItem key={w.id} onSelect={() => router.push(`/w/${w.id}`)}>
            <span className="flex-1 truncate">{w.name}</span>
            {w.id === current.id ? <CheckIcon /> : null}
          </MenuItem>
        ))}
        <MenuSeparator />
        <MenuItem onSelect={() => router.push('/workspaces/new')}>
          <PlusIcon />
          {t('nav.newWorkspace')}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

function AccountMenu({ user, small = false }: { user: ShellProps['user']; small?: boolean }) {
  const t = useT();
  const router = useRouter();
  async function signOut() {
    await authClient.signOut();
    router.replace('/sign-in');
    router.refresh();
  }
  const letter = (
    <span
      aria-hidden="true"
      className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ink text-[13px] font-semibold text-paper"
    >
      {user.name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
  return (
    <Menu>
      <MenuTrigger
        className={cn(
          'flex items-center gap-2.5 rounded-lg p-2 text-left hover:bg-ink/4',
          small ? 'size-11 justify-center' : 'w-full',
        )}
      >
        {letter}
        {/* What is on the button is part of its name, so people who speak to their computer can say it. */}
        <span className="sr-only">{`${t('nav.account')}: ${small ? user.name : ''}`}</span>
        {small ? null : (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{user.name}</span>
              <span className="block truncate text-xs text-muted">{user.email}</span>
            </span>
            <MoreIcon className="text-muted" />
          </>
        )}
      </MenuTrigger>
      <MenuContent align={small ? 'end' : 'start'}>
        <MenuLabel>
          <span className="block text-sm text-ink">{user.name}</span>
          <span className="block font-normal">{user.email}</span>
        </MenuLabel>
        <MenuSeparator />
        <MenuItem onSelect={signOut}>
          <SignOutIcon />
          {t('common.signOut')}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
