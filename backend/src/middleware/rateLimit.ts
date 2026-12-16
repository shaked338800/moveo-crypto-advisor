import { isIP } from 'net';
import { Request } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { AuthRequest } from './auth.middleware';

// Header to take the client IP from, e.g. `cf-connecting-ip`. Unset by default: then
// req.ip is used, which honours TRUST_PROXY_HOPS. Only set this after confirming that the
// proxy in front of the app always overwrites the header (see CLAUDE.md), otherwise
// clients can choose their own rate-limit key.
const CLIENT_IP_HEADER = process.env.CLIENT_IP_HEADER?.trim().toLowerCase() || undefined;

export const clientIp = (req: Request): string => {
  if (CLIENT_IP_HEADER) {
    const value = req.get(CLIENT_IP_HEADER)?.trim();
    if (value && isIP(value)) return value;
  }
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
};

const minutes = (n: number) => n * 60 * 1000;

// Per client IP, for unauthenticated routes.
export const ipLimiter = (windowMinutes: number, max: number, error: string) =>
  rateLimit({
    windowMs: minutes(windowMinutes),
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(clientIp(req)), // groups IPv6 addresses by /56 subnet
    message: { error },
  });

// Per authenticated user; mount after `authenticate`.
export const userLimiter = (windowMinutes: number, max: number) =>
  rateLimit({
    windowMs: minutes(windowMinutes),
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `user:${(req as AuthRequest).userId}`,
    message: { error: 'Too many requests. Please slow down and try again shortly.' },
  });
