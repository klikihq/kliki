import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });
// Tests use their own database so they never touch development data.
if (process.env['TEST_DATABASE_URL'])
  process.env['DATABASE_URL'] = process.env['TEST_DATABASE_URL'];
