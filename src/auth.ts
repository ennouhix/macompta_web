import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { prisma } from '@/lib/db';
import { verifyPassword } from '@/lib/password';
import { checkRateLimit, isRateLimited, resetRateLimit } from '@/lib/rate-limit';
import { logWarn } from '@/lib/logger';
import { loginSchema } from '@/lib/validation/schemas';

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  secret: process.env.AUTH_SECRET,
  session: {
    strategy: 'jwt',
    maxAge: 8 * 60 * 60,
    updateAge: 60 * 60,
  },
  pages: {
    signIn: '/fr/login',
  },
  providers: [
    Credentials({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials, request) {
        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) return null;
        const { email, password } = parsed.data;
        const forwarded = request.headers.get('x-forwarded-for') ?? '';
        const ip = forwarded.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'local';
        const key = `login:${ip}:${email}`;
        if (await isRateLimited(key)) {
          logWarn('auth_rate_limited', { email });
          throw new Error('RATE_LIMITED');
        }
        const user = await prisma.user.findUnique({ where: { email } });
        if (!user) {
          // Coût constant pour ne pas révéler l'existence de l'email par le timing
          await verifyPassword(
            '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$0000000000000000000000000000000000000000000',
            password,
          );
          await checkRateLimit(key);
          return null;
        }
        const valid = await verifyPassword(user.passwordHash, password);
        if (!valid) {
          await checkRateLimit(key);
          return null;
        }
        await resetRateLimit(key);
        return { id: user.id, email: user.email, name: user.name };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user && user.id) token.id = user.id;
      return token;
    },
    session({ session, token }) {
      if (session.user && typeof token.id === 'string') {
        session.user.id = token.id;
      }
      return session;
    },
  },
});
