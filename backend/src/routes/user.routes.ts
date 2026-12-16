import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware';
import { userLimiter } from '../middleware/rateLimit';
import { savePreferences, getMe } from '../controllers/user.controller';

const router = Router();

// Each new preference combination can mean new external API calls on the next dashboard load
const preferencesLimiter = userLimiter(60, 20);

router.get('/me', authenticate, getMe);
router.post('/preferences', authenticate, preferencesLimiter, savePreferences);

export default router;
