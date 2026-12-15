import { Request, Response, NextFunction } from 'express';
import { checkPremiumStatus } from '../lib/supabase';

/**
 * Premium Access Middleware
 *
 * Requires that the user:
 * 1. Is authenticated (req.user must be set by requireAuth middleware)
 * 2. Has premium_enabled = true in their profile
 *
 * Returns 402 Payment Required if user is not premium.
 * Returns 401 Unauthorized if user is not authenticated.
 *
 * Usage:
 * router.post('/api/generate', requireAuth, requirePremium, handler)
 */
export async function requirePremium(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // Check if user is authenticated (requireAuth should run first)
    if (!req.user) {
      res.status(401).json({
        success: false,
        error: 'Authentication required',
      });
      return;
    }

    // Check premium status
    const isPremium = await checkPremiumStatus(req.user.id);

    if (!isPremium) {
      console.log(`[Premium] User ${req.user.id} attempted premium action without subscription`);
      res.status(402).json({
        success: false,
        error: 'Premium subscription required',
        message: 'This feature requires a premium subscription ($5/month)',
        upgradeUrl: '/subscription',
      });
      return;
    }

    console.log(`[Premium] User ${req.user.id} verified as premium`);
    next();
  } catch (error) {
    console.error('[Premium] Middleware error:', error);
    res.status(500).json({
      success: false,
      error: 'Premium verification service error',
    });
  }
}
