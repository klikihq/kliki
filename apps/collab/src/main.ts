import { startLive } from './server';

/** Started by the web app (apps/web/live.cjs) when the first person opens the editor. */

const need = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

startLive({
  databaseUrl: need('DATABASE_URL'),
  secret: need('AUTH_SECRET'),
  appUrl: need('APP_URL'),
}).then(
  (live) => {
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      // Whatever happens, don't outlive the web app.
      setTimeout(() => process.exit(1), 8000).unref();
      void live.stop().finally(() => process.exit(0));
    };
    for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, stop);
    process.on('disconnect', stop);
    process.send?.({ port: live.port });
  },
  (error: unknown) => {
    console.error('Live editing did not start:', error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
