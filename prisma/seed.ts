import bcrypt from 'bcryptjs';
import { env } from '../src/config/env';
import { prisma } from '../src/lib/prisma';

/**
 * Creates (or promotes) the admin account used by PATCH /orders/:id/status.
 * Configure ADMIN_EMAIL and ADMIN_PASSWORD in .env, then run: npm run seed
 */
async function main() {
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) {
    console.log('ADMIN_EMAIL / ADMIN_PASSWORD not set — skipping admin seed.');
    return;
  }

  const password = await bcrypt.hash(env.ADMIN_PASSWORD, 12);

  const admin = await prisma.user.upsert({
    where: { email: env.ADMIN_EMAIL },
    update: { role: 'ADMIN' },
    create: {
      email: env.ADMIN_EMAIL,
      name: 'Store Admin',
      password,
      role: 'ADMIN',
    },
  });

  console.log(`Admin ready: ${admin.email} (role: ${admin.role})`);
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
