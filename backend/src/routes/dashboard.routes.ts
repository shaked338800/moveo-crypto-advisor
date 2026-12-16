import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware';
import { userLimiter } from '../middleware/rateLimit';
import { getDashboard, getChart } from '../controllers/dashboard.controller';

const router = Router();

// Shared by both routes: these are the ones that can reach external APIs
const dataLimiter = userLimiter(15, 60);

router.get('/', authenticate, dataLimiter, getDashboard);
router.get('/chart/:coinId', authenticate, dataLimiter, getChart);

export default router;
