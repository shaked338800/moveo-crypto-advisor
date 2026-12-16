import 'dotenv/config';

const REQUIRED_ENV_VARS = ['DATABASE_URL', 'JWT_SECRET', 'COINGECKO_API_KEY', 'NEWSDATA_API_KEY', 'OPENROUTER_API_KEY'];
const missing = REQUIRED_ENV_VARS.filter((key) => !process.env[key]);
if (missing.length > 0) {
  console.error(`Missing required environment variables: ${missing.join(', ')}`);
  process.exit(1);
}

import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import morgan from 'morgan';
import authRoutes from './routes/auth.routes';
import userRoutes from './routes/user.routes';
import dashboardRoutes from './routes/dashboard.routes';
import votesRoutes from './routes/votes.routes';
import { clientIp } from './middleware/rateLimit';

const app = express();
const PORT = process.env.PORT || 5000;

// On Render, requests reach the app through Render's proxy, which appends the client IP
// to X-Forwarded-For. Trusting a fixed number of hops (never `true`) makes req.ip — and
// therefore the rate limiters — use the real client IP without trusting client-supplied
// entries. Defaults to 1; set TRUST_PROXY_HOPS=0 when running without a proxy.
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS?.trim() || 1);
app.set('trust proxy', Number.isInteger(trustProxyHops) && trustProxyHops >= 0 ? trustProxyHops : 1);

app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:5173',
}));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(express.json());

app.get('/api/health', (req, res) => {
  // Temporary diagnostic for verifying proxy headers in a deployment (see CLAUDE.md).
  // Logs IP addresses, so enable it only while checking and turn it off afterwards.
  if (process.env.IP_DEBUG === '1') {
    console.log('IP debug:', JSON.stringify({
      reqIp: req.ip,
      rateLimitKeyIp: clientIp(req),
      xForwardedFor: req.get('x-forwarded-for') ?? null,
      cfConnectingIp: req.get('cf-connecting-ip') ?? null,
      trueClientIp: req.get('true-client-ip') ?? null,
    }));
  }
  res.json({ status: 'ok', message: 'Server is running' });
});

app.use('/api/auth', authRoutes);
app.use('/api/user', userRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/votes', votesRoutes);

// Global error handler — must be defined after all routes
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled error:', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
