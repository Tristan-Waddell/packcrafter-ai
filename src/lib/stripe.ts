/**
 * Stripe Client
 *
 * Centralized Stripe API client with proper configuration.
 * Never expose this client or its methods to the frontend.
 */

import Stripe from 'stripe';
import { env } from '../env';

// Initialize Stripe with secret key
export const stripe = new Stripe(env.STRIPE_SECRET_KEY, {
  apiVersion: '2026-01-28.clover', // Use latest stable API version
  typescript: true,
  appInfo: {
    name: 'PackCrafter AI',
    version: '1.0.0',
  },
});

/**
 * Get or create a Stripe customer for a user
 * @param userId Supabase user ID
 * @param email User email
 * @returns Stripe customer ID
 */
export async function getOrCreateCustomer(
  userId: string,
  email: string
): Promise<string> {
  // Customer will be looked up/created in the checkout session endpoint
  // This is a helper function for reference
  const customer = await stripe.customers.create({
    email,
    metadata: {
      supabase_user_id: userId,
    },
  });

  return customer.id;
}

/**
 * Create a Stripe Checkout Session for subscription purchase
 * @param customerId Stripe customer ID
 * @param priceId Stripe price ID
 * @param userId Supabase user ID (for metadata)
 * @param successUrl URL to redirect on successful payment
 * @param cancelUrl URL to redirect on canceled payment
 * @returns Checkout session with URL
 */
export async function createCheckoutSession(
  customerId: string,
  priceId: string,
  userId: string,
  successUrl: string,
  cancelUrl: string
): Promise<Stripe.Checkout.Session> {
  const session = await stripe.checkout.sessions.create({
    customer: customerId,
    line_items: [
      {
        price: priceId,
        quantity: 1,
      },
    ],
    mode: 'subscription',
    success_url: successUrl,
    cancel_url: cancelUrl,
    metadata: {
      supabase_user_id: userId,
    },
    subscription_data: {
      metadata: {
        supabase_user_id: userId,
      },
    },
    allow_promotion_codes: true,
    billing_address_collection: 'auto',
  });

  return session;
}

/**
 * Get subscription status
 * @param subscriptionId Stripe subscription ID
 * @returns Subscription object
 */
export async function getSubscription(
  subscriptionId: string
): Promise<Stripe.Subscription> {
  return await stripe.subscriptions.retrieve(subscriptionId);
}

/**
 * Check if a subscription status indicates premium access
 * @param status Stripe subscription status
 * @returns true if user should have premium access
 */
export function isPremiumStatus(
  status: Stripe.Subscription.Status
): boolean {
  // Active and trialing users get premium access
  // Past due gives 1 billing cycle grace period
  return status === 'active' || status === 'trialing' || status === 'past_due';
}

/**
 * Verify Stripe webhook signature
 * @param payload Raw request body
 * @param signature Stripe signature header
 * @returns Stripe event object
 * @throws Error if signature verification fails
 */
export function verifyWebhookSignature(
  payload: string | Buffer,
  signature: string
): Stripe.Event {
  try {
    return stripe.webhooks.constructEvent(
      payload,
      signature,
      env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    const error = err as Error;
    console.error('[Stripe] Webhook signature verification failed:', error.message);
    throw new Error(`Webhook signature verification failed: ${error.message}`);
  }
}
