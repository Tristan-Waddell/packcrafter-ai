/**
 * Billing API Routes
 *
 * Handles Stripe subscription checkout and webhook events.
 * CRITICAL: Never expose Stripe secret keys to the client.
 */

import { Router, Request, Response } from 'express';
import { z } from 'zod';
import Stripe from 'stripe';
import { requireAuth } from '../middleware/auth';
import {
  stripe,
  createCheckoutSession,
  verifyWebhookSignature,
  isPremiumStatus,
} from '../lib/stripe';
import { getAdminClient, Profile } from '../lib/supabase';
import { env } from '../env';

const router = Router();

/**
 * POST /api/billing/create-checkout-session
 *
 * Creates a Stripe Checkout Session for $5/month subscription.
 * Protected: Requires authentication.
 *
 * Returns: { url: string } - Redirect user to this URL
 */
router.post('/create-checkout-session', requireAuth, async (req: Request, res: Response) => {
  try {
    // User is guaranteed to exist due to requireAuth middleware
    const userId = req.user!.id;
    const userEmail = req.user!.email || '';

    console.log(`[Billing] Creating checkout session for user ${userId} (${userEmail})`);

    // Get or create Stripe customer
    const supabase = getAdminClient();
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('stripe_customer_id')
      .eq('id', userId)
      .single();

    if (profileError) {
      console.error('[Billing] Error fetching profile:', profileError);
      res.status(500).json({
        success: false,
        error: 'Failed to fetch user profile',
      });
      return;
    }

    let customerId = profile?.stripe_customer_id;

    // Create customer if doesn't exist
    if (!customerId) {
      console.log(`[Billing] Creating new Stripe customer for user ${userId}`);
      const customer = await stripe.customers.create({
        email: userEmail,
        metadata: {
          supabase_user_id: userId,
        },
      });

      customerId = customer.id;

      // Store customer ID in profile
      await supabase
        .from('profiles')
        .update({ stripe_customer_id: customerId })
        .eq('id', userId);

      console.log(`[Billing] Created Stripe customer ${customerId}`);
    }

    // Build success/cancel URLs
    const baseUrl = env.APP_BASE_URL || `http://localhost:${env.PORT}`;
    const successUrl = `${baseUrl}/subscription-success.html`;
    const cancelUrl = `${baseUrl}/subscription-cancel.html`;

    // Create Checkout Session
    const session = await createCheckoutSession(
      customerId,
      env.STRIPE_PRICE_ID,
      userId,
      successUrl,
      cancelUrl
    );

    console.log(`[Billing] Created checkout session ${session.id} for user ${userId}`);

    res.json({
      success: true,
      url: session.url,
    });
  } catch (error) {
    console.error('[Billing] Error creating checkout session:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create checkout session',
    });
  }
});

/**
 * POST /api/billing/create-portal-session
 *
 * Creates a Stripe Customer Portal session for subscription management.
 * Protected: Requires authentication.
 *
 * Returns: { url: string } - Redirect user to this URL
 */
router.post('/create-portal-session', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;

    console.log(`[Billing] Creating portal session for user ${userId}`);

    // Get user profile to find customer ID
    const supabase = getAdminClient();
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('stripe_customer_id')
      .eq('id', userId)
      .single();

    if (profileError || !profile?.stripe_customer_id) {
      console.error('[Billing] No customer ID found for user:', userId);
      res.status(400).json({
        success: false,
        error: 'No subscription found. Please subscribe first.',
      });
      return;
    }

    // Build return URL
    const baseUrl = env.APP_BASE_URL || `http://localhost:${env.PORT}`;
    const returnUrl = `${baseUrl}/settings.html`;

    // Create portal session
    const session = await stripe.billingPortal.sessions.create({
      customer: profile.stripe_customer_id,
      return_url: returnUrl,
    });

    console.log(`[Billing] Created portal session for user ${userId}`);

    res.json({
      success: true,
      url: session.url,
    });
  } catch (error) {
    console.error('[Billing] Error creating portal session:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create portal session',
    });
  }
});

/**
 * POST /api/billing/webhook
 *
 * Stripe webhook endpoint - handles subscription lifecycle events.
 * PUBLIC: No authentication (Stripe signature verification instead).
 *
 * CRITICAL: Must use raw body for signature verification.
 */
router.post('/webhook', async (req: Request, res: Response) => {
  const signature = req.headers['stripe-signature'];

  if (!signature || typeof signature !== 'string') {
    console.error('[Billing] Webhook: Missing or invalid stripe-signature header');
    res.status(400).json({ error: 'Missing signature' });
    return;
  }

  try {
    // Verify webhook signature (this validates the request came from Stripe)
    const event = verifyWebhookSignature(req.body, signature);

    console.log(`[Billing] Webhook received: ${event.type} (${event.id})`);

    // Handle different event types
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        await handleCheckoutComplete(session);
        break;
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        const subscription = event.data.object as Stripe.Subscription;
        await handleSubscriptionUpdate(subscription);
        break;
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription;
        await handleSubscriptionDeleted(subscription);
        break;
      }

      case 'invoice.payment_succeeded': {
        const invoice = event.data.object as Stripe.Invoice;
        await handlePaymentSucceeded(invoice);
        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice;
        await handlePaymentFailed(invoice);
        break;
      }

      default:
        console.log(`[Billing] Webhook: Unhandled event type ${event.type}`);
    }

    // Always return 200 to acknowledge receipt
    res.json({ received: true });
  } catch (error) {
    const err = error as Error;
    console.error('[Billing] Webhook error:', err.message);
    res.status(400).json({ error: err.message });
  }
});

/**
 * Handle checkout session completion
 */
async function handleCheckoutComplete(session: Stripe.Checkout.Session): Promise<void> {
  const userId = session.metadata?.supabase_user_id;
  const customerId = session.customer as string;
  const subscriptionId = session.subscription as string;

  if (!userId) {
    console.error('[Billing] Checkout complete but no user ID in metadata');
    return;
  }

  console.log(`[Billing] Checkout complete for user ${userId}, subscription ${subscriptionId}`);

  // Update profile with customer and subscription IDs
  const supabase = getAdminClient();
  await supabase
    .from('profiles')
    .update({
      stripe_customer_id: customerId,
      stripe_subscription_id: subscriptionId,
    })
    .eq('id', userId);

  // The subscription.created/updated event will handle setting premium_enabled
}

/**
 * Handle subscription creation or update
 */
async function handleSubscriptionUpdate(subscription: Stripe.Subscription): Promise<void> {
  const userId = subscription.metadata?.supabase_user_id;
  const customerId = subscription.customer as string;

  if (!userId) {
    // Try to find user by customer ID
    const supabase = getAdminClient();
    const { data: profile } = await supabase
      .from('profiles')
      .select('id')
      .eq('stripe_customer_id', customerId)
      .single();

    if (!profile) {
      console.error('[Billing] Subscription update but no user found for customer', customerId);
      return;
    }

    await updateUserPremiumStatus(profile.id, subscription);
  } else {
    await updateUserPremiumStatus(userId, subscription);
  }
}

/**
 * Handle subscription deletion/cancellation
 */
async function handleSubscriptionDeleted(subscription: Stripe.Subscription): Promise<void> {
  const userId = subscription.metadata?.supabase_user_id;
  const customerId = subscription.customer as string;

  console.log(`[Billing] Subscription deleted: ${subscription.id}`);

  // Find user
  let targetUserId = userId;
  if (!targetUserId) {
    const supabase = getAdminClient();
    const { data: profile } = await supabase
      .from('profiles')
      .select('id')
      .eq('stripe_customer_id', customerId)
      .single();

    if (!profile) {
      console.error('[Billing] Subscription deleted but no user found');
      return;
    }
    targetUserId = profile.id;
  }

  // Remove premium access
  const supabase = getAdminClient();
  await supabase
    .from('profiles')
    .update({
      premium_enabled: false,
      stripe_subscription_id: null,
      stripe_price_id: null,
    })
    .eq('id', targetUserId);

  console.log(`[Billing] Removed premium access for user ${targetUserId}`);
}

/**
 * Handle successful payment (renewal)
 */
async function handlePaymentSucceeded(invoice: Stripe.Invoice): Promise<void> {
  // Type assertion needed as subscription property may not be in all Invoice types
  const subscriptionField = (invoice as any).subscription;
  const subscriptionId = typeof subscriptionField === 'string'
    ? subscriptionField
    : subscriptionField?.id;

  if (!subscriptionId) {
    // Not a subscription invoice
    return;
  }

  console.log(`[Billing] Payment succeeded for subscription ${subscriptionId}`);

  // Fetch subscription to ensure premium status is current
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  const userId = subscription.metadata?.supabase_user_id;

  if (userId) {
    await updateUserPremiumStatus(userId, subscription);
  }
}

/**
 * Handle failed payment
 */
async function handlePaymentFailed(invoice: Stripe.Invoice): Promise<void> {
  // Type assertion needed as subscription property may not be in all Invoice types
  const subscriptionField = (invoice as any).subscription;
  const subscriptionId = typeof subscriptionField === 'string'
    ? subscriptionField
    : subscriptionField?.id;

  if (!subscriptionId) {
    return;
  }

  console.warn(`[Billing] Payment failed for subscription ${subscriptionId}`);

  // Fetch subscription to check status
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  const userId = subscription.metadata?.supabase_user_id;

  if (userId) {
    // Update status based on current subscription state
    // If past_due, Stripe gives grace period, so keep premium_enabled true
    // If unpaid or incomplete_expired, remove access
    await updateUserPremiumStatus(userId, subscription);
  }
}

/**
 * Update user's premium status based on subscription
 */
async function updateUserPremiumStatus(userId: string, subscription: Stripe.Subscription): Promise<void> {
  const premiumEnabled = isPremiumStatus(subscription.status);
  const priceId = subscription.items.data[0]?.price.id || null;

  console.log(
    `[Billing] Updating user ${userId}: premium=${premiumEnabled}, status=${subscription.status}`
  );

  const supabase = getAdminClient();
  const update: Partial<Profile> = {
    premium_enabled: premiumEnabled,
    stripe_subscription_id: subscription.id,
    stripe_price_id: priceId,
  };

  // Set premium_since if becoming premium for the first time
  if (premiumEnabled) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('premium_since')
      .eq('id', userId)
      .single();

    if (!profile?.premium_since) {
      update.premium_since = new Date().toISOString();
    }
  }

  await supabase
    .from('profiles')
    .update(update)
    .eq('id', userId);

  console.log(`[Billing] Updated premium status for user ${userId}`);
}

export default router;
