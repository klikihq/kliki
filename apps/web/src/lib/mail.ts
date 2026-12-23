import 'server-only';
import nodemailer, { type Transporter } from 'nodemailer';
import { getEnv } from '@/env';

let transport: Transporter | undefined;

/** Sends a plain-text email. Only call when SMTP is configured (features.email()). */
export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  const env = getEnv();
  if (!env.SMTP_HOST || !env.SMTP_FROM) throw new Error('Email is not configured');
  transport ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    // Fail in seconds, not minutes, when the mail server is unreachable.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? '' } } : {}),
  });
  await transport.sendMail({ from: env.SMTP_FROM, to, subject, text });
}
