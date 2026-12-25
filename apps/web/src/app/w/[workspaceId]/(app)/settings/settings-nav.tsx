'use client';

import {
  cn,
  CodeIcon,
  GeneralIcon,
  PaletteIcon,
  PlugIcon,
  ShieldIcon,
  SoundIcon,
  SparkIcon,
} from '@kliki/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useT } from '@/components/i18n';

const sections = [
  ['general', '', GeneralIcon],
  ['look', '/look', PaletteIcon],
  ['embedding', '/embedding', CodeIcon],
  ['privacy', '/privacy', ShieldIcon],
  ['ai', '/ai', SparkIcon],
  ['speech', '/speech', SoundIcon],
  ['tools', '/tools', PlugIcon],
] as const;

export function SettingsNav({ base }: { base: string }) {
  const t = useT();
  const pathname = usePathname();
  return (
    <nav aria-label={t('settings.nav')} className="md:w-48 md:shrink-0">
      <ul className="flex flex-wrap gap-1 md:flex-col md:gap-0.5">
        {sections.map(([name, path, Icon]) => {
          const active = pathname === `${base}${path}`;
          return (
            <li key={name}>
              <Link
                href={`${base}${path}`}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm pointer-coarse:min-h-11',
                  active ? 'bg-ink/7 font-semibold' : 'hover:bg-ink/4',
                )}
              >
                <Icon />
                {t(`settings.sections.${name}`)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
