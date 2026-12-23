'use client';

import type { MessageKey } from '@kliki/i18n';
import { fieldErrors, SignInInput } from '@kliki/schema';
import { Alert, Button, Field, Input } from '@kliki/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useT } from '@/components/i18n';
import { authClient } from '@/lib/auth-client';

type Props = { next?: string | undefined; google: boolean; canSignUp: boolean; failed?: boolean };

export function SignInForm({ next, google, canSignUp, failed }: Props) {
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<MessageKey | undefined>(
    failed ? 'signIn.otherFailed' : undefined,
  );
  const [fields, setFields] = useState<Record<string, string>>({});

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = SignInInput.safeParse({
      email: form.get('email'),
      password: form.get('password'),
    });
    if (!parsed.success) return setFields(fieldErrors(parsed.error));
    setFields({});
    setError(undefined);
    setPending(true);
    const { error } = await authClient.signIn.email(parsed.data);
    setPending(false);
    if (error) {
      setError(
        error.status === 429
          ? 'common.rateLimited'
          : error.status === 401
            ? 'signIn.invalid'
            : 'common.errorGeneric',
      );
      return;
    }
    router.replace(next ?? '/');
    router.refresh();
  }

  const fieldError = (name: string) => (fields[name] ? t(fields[name] as MessageKey) : undefined);
  const signUpHref = next ? `/sign-up?next=${encodeURIComponent(next)}` : '/sign-up';

  return (
    <div className="flex flex-col gap-6">
      {google ? (
        <>
          <Button
            variant="secondary"
            onClick={() =>
              authClient.signIn.social({
                provider: 'google',
                callbackURL: next ?? '/',
                errorCallbackURL: '/sign-in',
              })
            }
          >
            {t('signIn.google')}
          </Button>
          <p className="text-center text-sm text-muted">{t('signIn.or')}</p>
        </>
      ) : null}
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        {error ? <Alert tone="error">{t(error)}</Alert> : null}
        <Field label={t('fields.email')} error={fieldError('email')}>
          {(p) => <Input {...p} name="email" type="email" autoComplete="email" required />}
        </Field>
        <Field label={t('fields.password')} error={fieldError('password')}>
          {(p) => (
            <Input
              {...p}
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          )}
        </Field>
        <Button type="submit" disabled={pending} className="mt-2">
          {pending ? t('common.working') : t('signIn.submit')}
        </Button>
      </form>
      {canSignUp ? (
        <p className="text-sm text-muted">
          {t('signIn.noAccount')}{' '}
          <Link href={signUpHref} className="font-medium text-ink underline underline-offset-4">
            {t('signIn.createAccount')}
          </Link>
        </p>
      ) : null}
    </div>
  );
}
