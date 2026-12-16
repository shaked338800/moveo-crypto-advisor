import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

export interface AuthRequest extends Request {
  userId?: number;
  isDemo?: boolean;
}

export const authenticate = (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid token' });
    return;
  }

  const token = authHeader.split(' ')[1];

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET as string) as { userId: number; demo?: boolean };
    req.userId = payload.userId;
    req.isDemo = payload.demo === true;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
};

// Use after `authenticate` on routes that change or delete account-level data
// (email, password, account deletion). Demo visitors can still vote and edit preferences.
export const blockDemo = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (req.isDemo) {
    res.status(403).json({ error: 'Not available in demo mode' });
    return;
  }
  next();
};
