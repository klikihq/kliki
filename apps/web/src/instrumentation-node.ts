import { getEnv } from './env';

// Third-party usage reporting stays off, whatever the environment says.
delete process.env['BETTER_AUTH_TELEMETRY'];

try {
  getEnv();
  // Login rate limits need the visitor's real address. Without client-ip.cjs
  // a visitor could choose their own, so production refuses to run without it.
  if (
    process.env.NODE_ENV === 'production' &&
    !(globalThis as Record<symbol, unknown>)[Symbol.for('app.clientIpGuard')]
  ) {
    throw new Error(
      'Start the server with `node --require ./client-ip.cjs`. It sets the visitor address used for login rate limits.',
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

if (getEnv().BACKGROUND_JOBS === 'on') {
  void import('./lib/jobs')
    .then(({ startJobs }) => startJobs())
    .catch((error: unknown) =>
      console.error(
        'Background jobs did not start:',
        error instanceof Error ? error.message : error,
      ),
    );
}
