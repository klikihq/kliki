'use server';

import { db } from '@kliki/db';
import { fieldErrors, SignUpInput } from '@kliki/schema';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getEnv } from '@/env';
import { text, type ActionState } from '@/lib/action-state';
import { getAuth } from '@/lib/auth';
import { runAsSetup } from '@/lib/registration';

class AlreadySetUp extends Error {}

/** Creates the administrator. Works once: the first account on the server. */
export async function setupAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const values = { name: text(form, 'name'), email: text(form, 'email') };
  const parsed = SignUpInput.safeParse({ ...values, password: text(form, 'password') });
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };

  const setupToken = getEnv().SETUP_TOKEN;
  if (setupToken && text(form, 'setupToken') !== setupToken) {
    return { fields: { setupToken: 'setup.tokenWrong' }, values };
  }

  const requestHeaders = await headers();
  try {
    // The lock makes two setup attempts at the same moment run one after the other.
    await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(726354001)`;
        if ((await tx.user.count()) > 0) throw new AlreadySetUp();
        await runAsSetup(() =>
          getAuth().api.signUpEmail({ body: parsed.data, headers: requestHeaders }),
        );
      },
      { timeout: 30_000 },
    );
  } catch (error) {
    if (error instanceof AlreadySetUp) redirect('/sign-in');
    throw error;
  }
  redirect('/onboarding');
}
