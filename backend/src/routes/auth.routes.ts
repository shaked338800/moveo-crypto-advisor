import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { register, login, demoLogin } from '../controllers/auth.controller';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,                   // max 10 requests per IP per window
  message: { error: 'Too many attempts. Please try again in 15 minutes.' },
});

// Separate from authLimiter so demo traffic never uses up real login attempts.
// Each demo session creates a user, so this also caps database growth per IP.
const demoLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,                   // max 5 demo sessions per IP per window
  message: { error: 'Too many demo sessions. Please try again later.' },
});

router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);
router.post('/demo', demoLimiter, demoLogin);

export default router;
