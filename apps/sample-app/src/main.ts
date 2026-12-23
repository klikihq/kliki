import { startFakeAi } from './fake-ai.ts';
import { startSampleApp } from './server.ts';

// Starts the sample product, and with FAKE_AI_PORT also the stand-in AI for tests.
const app = await startSampleApp(Number(process.env.PORT ?? 4300), process.env.HOST ?? '127.0.0.1');
process.stdout.write(`Harbour, the sample product, is at ${app.url}\n`);

if (process.env.FAKE_AI_PORT) {
  const ai = await startFakeAi(Number(process.env.FAKE_AI_PORT), process.env.HOST ?? '127.0.0.1');
  process.stdout.write(`The stand-in AI is at ${ai.url}\n`);
}
