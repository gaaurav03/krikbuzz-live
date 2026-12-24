/**
 * Create or update the admin account from ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_NAME.
 * Usage: npm run seed:admin
 */
import { env } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { ensureAdminAccount } from '../services/auth/authService.js';

try {
  await connectDatabase(env.mongoUri);
  const admin = await ensureAdminAccount(env.admin);
  if (!admin) {
    console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD in .env first.');
    process.exitCode = 1;
  } else {
    console.log(`Admin ready: ${admin.email}`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
