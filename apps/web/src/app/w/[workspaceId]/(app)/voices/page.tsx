import type { Metadata } from 'next';
import { getT } from '@/lib/i18n';
import { can } from '@/lib/permissions';
import { voiceLangs } from '@/lib/voice-words';
import { listMyVoices } from '@/lib/voices';
import { loadWorkspace } from '@/lib/workspace-context';
import { MakeVoice } from './make-voice';
import { MyVoice } from './my-voice';

export const metadata: Metadata = { title: 'My voice' };

export default async function VoicesPage(props: PageProps<'/w/[workspaceId]/voices'>) {
  const { workspaceId } = await props.params;
  const { user, member } = await loadWorkspace(workspaceId);
  if (!member) return null;
  const t = getT();
  const mine = await listMyVoices(user.id, workspaceId);
  return (
    <div className="flex max-w-3xl flex-col gap-10">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{t('voices.title')}</h1>
        <p className="mt-2 text-muted">{t('voices.intro')}</p>
      </div>
      {mine.canMake && mine.recipient ? (
        <MakeVoice
          workspaceId={workspaceId}
          consent={mine.consent}
          recipient={mine.recipient}
          name={user.name}
          langs={voiceLangs}
        />
      ) : (
        <p>{t(can(member.role, 'demos.edit') ? 'voices.off' : 'voices.viewer')}</p>
      )}
      <section aria-labelledby="mine-title">
        <h2 id="mine-title" className="text-xl font-semibold">
          {t('voices.mine')}
        </h2>
        {mine.voices.length ? (
          <ul className="mt-4 flex flex-col gap-4">
            {mine.voices.map((v) => (
              <MyVoice key={v.id} workspaceId={workspaceId} voice={v} members={mine.members} />
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">{t('voices.none')}</p>
        )}
      </section>
    </div>
  );
}
