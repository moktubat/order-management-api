import bcrypt from 'bcryptjs';
import type { User } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { ApiError } from '../../utils/ApiError';
import { signToken } from '../../utils/jwt';
import type { LoginInput, RegisterInput } from './auth.schema';

const SALT_ROUNDS = 12;

const toPublicUser = (user: User) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  createdAt: user.createdAt,
});

const issueToken = (user: User) => {
  const token = signToken({ sub: user.id, email: user.email, role: user.role });
  return { token, user: toPublicUser(user) };
};

export const authService = {
  async register(input: RegisterInput) {
    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw ApiError.conflict('An account with that email already exists');
    }

    const password = await bcrypt.hash(input.password, SALT_ROUNDS);
    const user = await prisma.user.create({
      data: { name: input.name, email: input.email, password },
    });

    return issueToken(user);
  },

  async login(input: LoginInput) {
    const user = await prisma.user.findUnique({ where: { email: input.email } });
    // Same message for unknown email and wrong password: don't leak accounts.
    if (!user || !(await bcrypt.compare(input.password, user.password))) {
      throw ApiError.unauthorized('Invalid email or password');
    }
    return issueToken(user);
  },

  async me(userId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw ApiError.notFound('User not found');
    return toPublicUser(user);
  },
};
