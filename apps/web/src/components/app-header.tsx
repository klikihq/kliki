'use client';

import { Logo } from '@kliki/brand/react';
import {
  CheckIcon,
  ChevronDownIcon,
  cn,
  KeyIcon,
  SoundIcon,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
  PlusIcon,
  RecordIcon,
  SignOutIcon,
} from '@kliki/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { authClient } from '@/lib/auth-client';
import { useT } from './i18n';

type Props = {
  current: { id: string; name: string };
  workspaces: { id: string; name: string }[];
  user: { name: string; email: string };
  showLeads: boolean;
  showSettings: boolean;
  showApi: boolean;
};

export function AppHeader({ current, workspaces, user, showLeads, showSettings, showApi }: Props) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const base = `/w/${current.id}`;
  const links = [
    { href: base, label: t('nav.home') },
    { href: `${base}/pages`, label: t('nav.pages') },
    ...(showLeads
      ? [
          { href: `${base}/leads`, label: t('nav.leads') },
          { href: `${base}/assistant`, label: t('nav.assistant') },
        ]
      : []),
    { href: `${base}/members`, label: t('nav.members') },
    ...(showSettings ? [{ href: `${base}/settings`, label: t('nav.settings') }] : []),
  ];

  async function signOut() {
    await authClient.signOut();
    router.replace('/sign-in');
    router.refresh();
  }

  return (
    <header className="border-b border-line bg-paper">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <Link href="/" className="rounded-md" aria-label={t('nav.home')}>
          <Logo variant="icon" className="h-8" pulseOnClick={false} />
        </Link>

        <Menu>
          <MenuTrigger className="flex min-h-10 max-w-60 items-center gap-2 rounded-lg px-2 text-sm font-medium hover:bg-surface">
            <span className="truncate">{current.name}</span>
            <ChevronDownIcon />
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

        <nav
          aria-label={current.name}
          className="order-last flex w-full flex-wrap gap-1 sm:order-none sm:w-auto"
        >
          {links.map((link) => {
            const active = link.href === base ? pathname === base : pathname.startsWith(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-10 items-center rounded-lg px-3 text-sm',
                  active ? 'bg-surface font-medium text-ink' : 'text-muted hover:text-ink',
                )}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto">
          <Menu>
            <MenuTrigger
              className="flex size-10 items-center justify-center rounded-full bg-ink text-sm font-semibold text-paper"
              aria-label={`${t('nav.account')}: ${user.name}`}
            >
              {user.name.trim().charAt(0).toUpperCase() || '?'}
            </MenuTrigger>
            <MenuContent align="end">
              <MenuLabel>
                <span className="block text-sm text-ink">{user.name}</span>
                <span className="block">{user.email}</span>
              </MenuLabel>
              <MenuSeparator />
              <MenuItem onSelect={() => router.push('/recorders')}>
                <RecordIcon />
                {t('nav.recorder')}
              </MenuItem>
              <MenuItem onSelect={() => router.push(`${base}/voices`)}>
                <SoundIcon />
                {t('nav.voices')}
              </MenuItem>
              {showApi ? (
                <MenuItem onSelect={() => router.push(`${base}/api`)}>
                  <KeyIcon />
                  {t('nav.api')}
                </MenuItem>
              ) : null}
              <MenuItem onSelect={signOut}>
                <SignOutIcon />
                {t('common.signOut')}
              </MenuItem>
            </MenuContent>
          </Menu>
        </div>
      </div>
    </header>
  );
}
