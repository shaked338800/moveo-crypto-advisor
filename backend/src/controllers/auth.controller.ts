import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { randomBytes, randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import prisma from '../prisma';
import { registerSchema, loginSchema } from '../schemas/auth.schema';

export const register = async (req: Request, res: Response) => {
  try {
    const result = registerSchema.safeParse(req.body);
    if (!result.success) {
      res.status(400).json({ error: result.error.issues[0].message });
      return;
    }

    const { name, email, password } = result.data;

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      res.status(409).json({ error: 'Email already in use' });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { name, email, passwordHash },
    });

    const token = jwt.sign(
      { userId: user.id },
      process.env.JWT_SECRET as string,
      { expiresIn: '7d' }
    );

    res.status(201).json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        onboardingCompleted: user.onboardingCompleted,
        isDemo: user.isDemo,
        preference: null,
      },
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const login = async (req: Request, res: Response) => {
  try {
    const result = loginSchema.safeParse(req.body);
    if (!result.success) {
      res.status(400).json({ error: result.error.issues[0].message });
      return;
    }

    const { email, password } = result.data;

    const user = await prisma.user.findUnique({
      where: { email },
      include: { preference: true },
    });
    if (!user) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const token = jwt.sign(
      { userId: user.id },
      process.env.JWT_SECRET as string,
      { expiresIn: '7d' }
    );

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        onboardingCompleted: user.onboardingCompleted,
        isDemo: user.isDemo,
        preference: user.preference,
      },
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// --- Demo access ---

const DEMO_PREFERENCES = {
  coins: ['Bitcoin', 'Ethereum', 'Solana'],
  investorType: 'HODLer',
  contentTypes: ['Market News', 'Charts', 'Social', 'Fun'],
};
const DEMO_TOKEN_TTL = '2h';
const DEMO_USER_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const DEMO_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

let lastDemoCleanupAt = 0;

// Deletes expired demo users (their preference and votes cascade).
// Runs at most once per interval, only when a new demo session starts, and never blocks the response.
const cleanupExpiredDemoUsers = () => {
  const now = Date.now();
  if (now - lastDemoCleanupAt < DEMO_CLEANUP_INTERVAL_MS) return;
  lastDemoCleanupAt = now;

  prisma.user
    .deleteMany({ where: { isDemo: true, createdAt: { lt: new Date(now - DEMO_USER_MAX_AGE_MS) } } })
    .then(({ count }) => {
      if (count > 0) console.log(`Deleted ${count} expired demo user(s)`);
    })
    .catch((err) => console.error('Demo cleanup error:', err));
};

// Each visitor gets their own short-lived account, so demo data is never shared.
// The account has an unguessable password, so it can only be reached through this token.
export const demoLogin = async (_req: Request, res: Response) => {
  try {
    cleanupExpiredDemoUsers();

    const passwordHash = await bcrypt.hash(randomBytes(32).toString('hex'), 10);
    const user = await prisma.user.create({
      data: {
        name: 'Demo Visitor',
        email: `demo-${randomUUID()}@demo.local`,
        passwordHash,
        isDemo: true,
        onboardingCompleted: true,
        preference: { create: DEMO_PREFERENCES },
      },
      include: { preference: true },
    });

    const token = jwt.sign(
      { userId: user.id, demo: true },
      process.env.JWT_SECRET as string,
      { expiresIn: DEMO_TOKEN_TTL }
    );

    res.status(201).json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        onboardingCompleted: user.onboardingCompleted,
        isDemo: user.isDemo,
        preference: user.preference,
      },
    });
  } catch (err) {
    console.error('Demo login error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
};
