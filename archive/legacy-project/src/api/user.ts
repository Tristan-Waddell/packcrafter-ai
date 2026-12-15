/**
 * User API Routes
 *
 * Handles user account management operations.
 */

import { Router, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth';
import { getAdminClient } from '../lib/supabase';
import { stripe } from '../lib/stripe';

const router = Router();

/**
 * DELETE /api/user/account
 *
 * Deletes the current user's account and all associated data.
 * Protected: Requires authentication.
 *
 * This will:
 * 1. Cancel active Stripe subscriptions
 * 2. Delete user jobs from database
 * 3. Delete user profile from database
 * 4. Delete user from Supabase auth
 */
router.delete('/account', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const userEmail = req.user!.email || 'unknown';

    console.log(`[User] Account deletion requested for user ${userId} (${userEmail})`);

    const supabase = getAdminClient();

    // Get user profile with Stripe info
    const { data: profile } = await supabase
      .from('profiles')
      .select('stripe_customer_id, stripe_subscription_id')
      .eq('id', userId)
      .single();

    // Cancel Stripe subscription if exists
    if (profile?.stripe_subscription_id) {
      try {
        await stripe.subscriptions.cancel(profile.stripe_subscription_id);
        console.log(`[User] Canceled subscription ${profile.stripe_subscription_id}`);
      } catch (error) {
        console.error('[User] Error canceling subscription:', error);
        // Continue with deletion even if Stripe fails
      }
    }

    // Delete user jobs
    const { error: jobsError } = await supabase
      .from('jobs')
      .delete()
      .eq('user_id', userId);

    if (jobsError) {
      console.error('[User] Error deleting jobs:', jobsError);
    }

    // Delete user profile
    const { error: profileError } = await supabase
      .from('profiles')
      .delete()
      .eq('id', userId);

    if (profileError) {
      console.error('[User] Error deleting profile:', profileError);
    }

    // Delete user from auth (this will cascade delete due to foreign keys)
    const { error: authError } = await supabase.auth.admin.deleteUser(userId);

    if (authError) {
      console.error('[User] Error deleting auth user:', authError);
      res.status(500).json({
        success: false,
        error: 'Failed to delete account',
      });
      return;
    }

    console.log(`[User] Successfully deleted account for user ${userId}`);

    res.json({
      success: true,
      message: 'Account deleted successfully',
    });
  } catch (error) {
    console.error('[User] Error deleting account:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete account',
    });
  }
});

export default router;
