import { db } from '@kliki/db';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { getSession } from '@/lib/session';
import { listWorkspaces } from '@/lib/workspaces';

/** Sends everyone to the right place: setup, sign-in, onboarding or their workspace. */
export default async function Home() {
  await connection();
  if ((await db.user.count()) === 0) redirect('/setup');
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const [first] = await listWorkspaces(session.user.id);
  redirect(first ? `/w/${first.id}` : '/onboarding');
}
