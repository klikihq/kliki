'use client';

import type { MessageKey } from '@kliki/i18n';
import { fieldErrors, PASSWORD_MIN, SignUpInput } from '@kliki/schema';
import { Alert, Button, Field, Input } from '@kliki/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useT } from '@/components/i18n';
import { authClient } from '@/lib/auth-client';

type Props = { next?: string | undefined; google: boolean; lockedEmail?: string | undefined };

export function SignUpForm({ next, google, lockedEmail }: Props) {
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<MessageKey>();
  const [fields, setFields] = useState<Record<string, string>>({});

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = SignUpInput.safeParse({
      name: form.get('name'),
      email: lockedEmail ?? form.get('email'),
      password: form.get('password'),
    });
    if (!parsed.success) return setFields(fieldErrors(parsed.error));
    setFields({});
    setError(undefined);
    setPending(true);
    const { error } = await authClient.signUp.email(parsed.data);
    setPending(false);
    if (error) {
      if (error.status === 429) setError('common.rateLimited');
      else if (
        error.code === 'USER_ALREADY_EXISTS' ||
        error.code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL'
      )
        setError('signUp.emailTaken');
      else if (error.status === 403) setError('signUp.closed');
      else setError('common.errorGeneric');
      return;
    }
    router.replace(next ?? '/');
    router.refresh();
  }

  const fieldError = (name: string) =>
    fields[name] ? t(fields[name] as MessageKey, { min: PASSWORD_MIN, max: 128 }) : undefined;
  const signInHref = next ? `/sign-in?next=${encodeURIComponent(next)}` : '/sign-in';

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
        <Field label={t('fields.name')} error={fieldError('name')}>
          {(p) => <Input {...p} name="name" autoComplete="name" required />}
        </Field>
        <Field label={t('fields.email')} error={fieldError('email')}>
          {(p) =>
            lockedEmail ? (
              <Input {...p} name="email" type="email" value={lockedEmail} readOnly />
            ) : (
              <Input {...p} name="email" type="email" autoComplete="email" required />
            )
          }
        </Field>
        <Field
          label={t('fields.password')}
          hint={t('fields.passwordHint', { min: PASSWORD_MIN })}
          error={fieldError('password')}
        >
          {(p) => (
            <Input
              {...p}
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={PASSWORD_MIN}
              required
            />
          )}
        </Field>
        <Button type="submit" disabled={pending} className="mt-2">
          {pending ? t('common.working') : t('signUp.submit')}
        </Button>
      </form>
      <p className="text-sm text-muted">
        {t('signUp.haveAccount')}{' '}
        <Link href={signInHref} className="font-medium text-ink underline underline-offset-4">
          {t('signUp.signIn')}
        </Link>
      </p>
    </div>
  );
}
