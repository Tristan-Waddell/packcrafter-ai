import { Request, Response, NextFunction } from 'express';
import { verifyToken, User } from '../lib/supabase';

/**
 * Extend Express Request to include user and token
 */
declare global {
  namespace Express {
    interface Request {
      user?: User;
      supabaseToken?: string;
    }
  }
}

/**
 * Authentication middleware - requires valid Supabase JWT
 *
 * Extracts Bearer token from Authorization header, validates it with Supabase,
 * and attaches the user to the request object.
 *
 * Usage: router.post('/protected', requireAuth, handler)
 */
export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;

    // Check for Authorization header
    if (!authHeader) {
      res.status(401).json({
        success: false,
        error: 'Authorization header is required',
      });
      return;
    }

    // Check for Bearer token format
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        success: false,
        error: 'Invalid authorization format. Use: Bearer <token>',
      });
      return;
    }

    const token = authHeader.substring(7); // Remove 'Bearer '

    // Basic token validation
    if (!token || token.length < 10) {
      res.status(401).json({
        success: false,
        error: 'Invalid token',
      });
      return;
    }

    // Verify token with Supabase
    const user = await verifyToken(token);

    if (!user) {
      res.status(401).json({
        success: false,
        error: 'Invalid or expired token',
      });
      return;
    }

    // Attach user and token to request
    req.user = user;
    req.supabaseToken = token;

    console.log(`[Auth] Authenticated user: ${user.id} (${user.email})`);
    next();
  } catch (error) {
    console.error('[Auth] Middleware error:', error);
    res.status(500).json({
      success: false,
      error: 'Authentication service error',
    });
  }
}

/**
 * Optional authentication middleware
 *
 * Attaches user to request if valid token is present, but doesn't reject
 * unauthenticated requests. Useful for endpoints that have different behavior
 * for authenticated vs anonymous users.
 *
 * Usage: router.get('/public', optionalAuth, handler)
 */
export async function optionalAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;

  // No auth header - continue without user
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next();
    return;
  }

  const token = authHeader.substring(7);

  // Invalid token format - continue without user
  if (!token || token.length < 10) {
    next();
    return;
  }

  try {
    const user = await verifyToken(token);

    if (user) {
      req.user = user;
      req.supabaseToken = token;
      console.log(`[Auth] Optional auth: user ${user.id}`);
    }
  } catch {
    // Silently continue without user on verification error
  }

  next();
}
