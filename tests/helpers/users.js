import bcrypt from 'bcrypt';
import { User, ROLES } from '../../server/src/models/User.js';
import { signToken } from '../../server/src/services/auth/authService.js';

let counter = 0;

export async function createUser({ role = ROLES.FAN, name } = {}) {
  counter += 1;
  const user = await User.create({
    email: `user${counter}-${Date.now()}@test.dev`,
    passwordHash: await bcrypt.hash('password123', 4),
    name: name ?? `Fan ${counter}`,
    role,
  });
  return { user, token: signToken(user), auth: { Authorization: `Bearer ${signToken(user)}` } };
}
