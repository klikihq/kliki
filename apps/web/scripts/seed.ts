/**
 * Development seed data. Invented people and names only.
 * Run: pnpm db:seed   (refuses to run in production or on a database that already has users)
 *
 * Accounts (password for all: dev-password-123):
 *   admin@example.com   server administrator, owner of "Example Studio"
 *   editor@example.com  editor in "Example Studio"
 *   viewer@example.com  viewer in "Example Studio"
 */
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });

const PASSWORD = 'dev-password-123';

async function main() {
  if (process.env['NODE_ENV'] === 'production') throw new Error('Refusing to seed in production.');
  const { db } = await import('@kliki/db');
  const { hashPassword } = await import('better-auth/crypto');

  if ((await db.user.count()) > 0) {
    console.log('The database already has users. Nothing seeded.');
    return;
  }

  const hash = await hashPassword(PASSWORD);
  const people = [
    { name: 'Alex Admin', email: 'admin@example.com', isAdmin: true, role: 'owner' as const },
    { name: 'Eden Editor', email: 'editor@example.com', isAdmin: false, role: 'editor' as const },
    { name: 'Vic Viewer', email: 'viewer@example.com', isAdmin: false, role: 'viewer' as const },
  ];

  await db.$transaction(async (tx) => {
    const workspace = await tx.workspace.create({ data: { name: 'Example Studio' } });
    for (const person of people) {
      const id = randomUUID().replaceAll('-', '');
      await tx.user.create({
        data: {
          id,
          name: person.name,
          email: person.email,
          emailVerified: true,
          isAdmin: person.isAdmin,
          accounts: {
            create: { id: randomUUID(), accountId: id, providerId: 'credential', password: hash },
          },
          memberships: { create: { workspaceId: workspace.id, role: person.role } },
        },
      });
    }
  });
  console.log(`Seeded 3 accounts and 1 workspace. Password for all: ${PASSWORD}`);
  await db.$disconnect();
}

await main();
