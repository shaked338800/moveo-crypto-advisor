import { Router } from 'express';
import { ipLimiter } from '../middleware/rateLimit';
import { register, login, demoLogin } from '../controllers/auth.controller';

const router = Router();

const authLimiter = ipLimiter(15, 10, 'Too many attempts. Please try again in 15 minutes.');

// Separate from authLimiter so demo traffic never uses up real login attempts.
// Each demo session creates a user, so this also caps database growth per IP.
const demoLimiter = ipLimiter(60, 5, 'Too many demo sessions. Please try again later.');

router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);
router.post('/demo', demoLimiter, demoLogin);

export default router;
