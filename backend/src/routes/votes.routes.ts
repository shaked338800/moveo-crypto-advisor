import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware';
import { userLimiter } from '../middleware/rateLimit';
import { getVotes, submitVote } from '../controllers/votes.controller';

const router = Router();

router.get('/', authenticate, getVotes);
router.post('/', authenticate, userLimiter(15, 100), submitVote);

export default router;
