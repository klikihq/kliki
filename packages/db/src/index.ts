import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

export * from './generated/prisma/client';

/** A new client. Prefer the shared `db` unless you need a separate connection pool. */
export function createDb(url: string | undefined = process.env['DATABASE_URL']): PrismaClient {
  if (!url) throw new Error('DATABASE_URL is not set');
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
}

const shared = globalThis as unknown as { __db?: PrismaClient };

/** The shared client, created on first use so builds do not need a database. */
export function getDb(): PrismaClient {
  shared.__db ??= createDb();
  return shared.__db;
}

export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const client = getDb();
    const value = Reflect.get(client, property, client) as unknown;
    return typeof value === 'function'
      ? (value as (...args: unknown[]) => unknown).bind(client)
      : value;
  },
});
