import { PageHeader, Section } from '@kliki/ui';
import type { Metadata } from 'next';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { voiceLangs } from '@/lib/voice-words';
import { listMyVoices } from '@/lib/voices';
import { loadWorkspace } from '@/lib/workspace-context';
import { MakeVoice } from './make-voice';
import { MyVoice } from './my-voice';

export const metadata: Metadata = { title: 'Voices' };

export default async function VoicesPage(props: PageProps<'/w/[workspaceId]/voices'>) {
  const { workspaceId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null;
  const t = getT();
  const mine = await listMyVoices(user.id, workspaceId);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('voices.title')} intro={t('voices.intro')} />
      {mine.canMake && mine.recipient ? (
        <MakeVoice
          workspaceId={workspaceId}
          consent={mine.consent}
          recipient={mine.recipient}
          name={user.name}
          langs={voiceLangs}
        />
      ) : (
        <p className="rounded-xl border border-line bg-paper p-6 text-sm shadow-xs">
          {t(can(member.role, 'demos.edit') ? 'voices.off' : 'voices.viewer')}
        </p>
      )}
      <Section title={t('voices.mine')} flush>
        {mine.voices.length ? (
          <ul className="divide-y divide-line">
            {mine.voices.map((v) => (
              <MyVoice key={v.id} workspaceId={workspaceId} voice={v} members={mine.members} />
            ))}
          </ul>
        ) : (
          <p className="px-5 py-5 text-sm text-muted sm:px-6">{t('voices.none')}</p>
        )}
      </Section>
    </div>
  );
}
