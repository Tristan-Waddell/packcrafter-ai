# Stripe Subscription Setup Guide

This guide explains how to configure and test the $5/month subscription paywall for PackCrafter AI.

## Overview

The subscription system uses:
- **Stripe Checkout** for secure payment processing
- **Stripe Webhooks** to sync subscription status with Supabase
- **Supabase profiles table** to store premium status
- Server-side enforcement via middleware

---

## 1. Stripe Account Setup

### Create Stripe Account
1. Go to https://stripe.com and create an account
2. Complete business verification (can test in Test Mode first)
3. Navigate to Dashboard → Developers → API Keys

### Get API Keys
You'll need:
- **Secret Key** (sk_test_... or sk_live_...)
- **Webhook Secret** (whsec_... - created in step 3)

---

## 2. Create Subscription Product

### Create Product in Stripe Dashboard
1. Go to **Products** → **+ Add Product**
2. Configure:
   - **Name**: PackCrafter Premium
   - **Description**: AI-powered modpack generation
   - **Pricing**: $5.00 USD / month (recurring)
   - **Billing period**: Monthly
3. Click **Save Product**
4. Copy the **Price ID** (starts with `price_...`)

---

## 3. Configure Webhooks

### Create Webhook Endpoint
1. Go to **Developers** → **Webhooks** → **+ Add endpoint**
2. **Endpoint URL**: `https://your-domain.com/api/billing/webhook`
   - For local testing: Use ngrok or similar tunnel
3. **Events to send**:
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_succeeded`
   - `invoice.payment_failed`
4. Click **Add endpoint**
5. Copy the **Signing secret** (whsec_...)

---

## 4. Environment Configuration

### Update .env file
Add these variables to your `.env`:

```bash
# Stripe Configuration
STRIPE_SECRET_KEY=sk_test_your_secret_key_here
STRIPE_WEBHOOK_SECRET=whsec_your_webhook_secret_here
STRIPE_PRICE_ID=price_your_recurring_price_id_here

# App Base URL (for Stripe redirects)
APP_BASE_URL=https://your-domain.com
```

### Local Development
For local testing with webhooks:
```bash
APP_BASE_URL=http://localhost:3000
```

Use Stripe CLI to forward webhooks:
```bash
stripe listen --forward-to localhost:3000/api/billing/webhook
```

---

## 5. Database Migration

### Run Supabase Migration

The migration file `supabase/migrations/20260204000000_add_billing_to_profiles.sql` must be applied to your Supabase database.

#### Option A: Supabase Dashboard (SQL Editor)
1. Go to your Supabase project → SQL Editor
2. Click **+ New Query**
3. Copy the contents of the migration file
4. Click **Run**

#### Option B: Supabase CLI
```bash
supabase db push
```

This creates:
- `profiles` table with billing fields
- Triggers for auto-creating profiles on signup
- Row Level Security policies
- Indexes for performance

---

## 6. Testing the Integration

### Test Mode Checklist

#### 1. Test User Signup/Login
```bash
# Start your server
npm run dev
```
- Go to http://localhost:3000/signup.html
- Create a test account
- Navigate to /generate.html
- Verify premium paywall is shown

#### 2. Test Subscription Flow
- Click "Subscribe Now" button
- Use Stripe test card: `4242 4242 4242 4242`
- Expiry: Any future date (e.g., 12/34)
- CVC: Any 3 digits (e.g., 123)
- Complete checkout
- Verify redirect to success page
- Check database: `premium_enabled` should be `true`

#### 3. Test Premium Access
- Go back to /generate.html
- Verify generation form is now visible
- Try generating a modpack
- Should succeed without 402 error

#### 4. Test Webhook Events
Check server logs for:
```
[Billing] Webhook received: checkout.session.completed
[Billing] Checkout complete for user <uuid>
[Billing] Webhook received: customer.subscription.created
[Billing] Updating user <uuid>: premium=true, status=active
```

#### 5. Test Subscription Cancellation
In Stripe Dashboard:
1. Go to **Customers** → Select test customer
2. Click on subscription → **Cancel subscription**
3. Choose "Cancel immediately"
4. Check webhook logs: subscription.deleted event
5. Check database: `premium_enabled` should be `false`
6. Go to /generate.html → paywall should appear again

---

## 7. Production Deployment

### Checklist Before Going Live

- [ ] Switch to Live Mode in Stripe Dashboard
- [ ] Update `.env` with live keys (sk_live_... and price_...)
- [ ] Update webhook endpoint URL to production domain
- [ ] Update `APP_BASE_URL` to production domain
- [ ] Test subscription flow with real card (then refund)
- [ ] Verify webhook signature validation is working
- [ ] Set up Stripe email receipts (Dashboard → Settings → Emails)
- [ ] Configure customer portal (for self-service cancellation)
- [ ] Monitor Stripe Dashboard for failed payments

### Render Deployment
In Render dashboard, set environment variables:
```
STRIPE_SECRET_KEY=sk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PRICE_ID=price_...
APP_BASE_URL=https://your-app.onrender.com
```

Then update webhook URL in Stripe:
- Old: Your test/ngrok URL
- New: `https://your-app.onrender.com/api/billing/webhook`

---

## 8. Monitoring & Maintenance

### Key Metrics to Watch
- **Stripe Dashboard → Home**: Subscription metrics
- **Webhook logs**: Check for failed deliveries
- **Server logs**: Monitor `[Billing]` entries for errors

### Common Issues

#### Webhook signature verification fails
- **Cause**: Using wrong webhook secret
- **Fix**: Ensure `STRIPE_WEBHOOK_SECRET` matches the endpoint

#### Premium not updating after payment
- **Cause**: Webhook not configured or failing
- **Fix**: Check webhook endpoint is reachable and logs show events

#### 402 errors even with premium
- **Cause**: Database not updated or middleware error
- **Fix**: Check `premium_enabled` in profiles table, verify middleware is applied

#### Checkout redirects to wrong URL
- **Cause**: `APP_BASE_URL` not set or incorrect
- **Fix**: Update environment variable and restart server

---

## 9. Stripe CLI (Local Testing)

### Install Stripe CLI
```bash
# macOS
brew install stripe/stripe-cli/stripe

# Windows
scoop install stripe

# Linux
# See: https://stripe.com/docs/stripe-cli#install
```

### Login and Forward Webhooks
```bash
# Login to Stripe
stripe login

# Forward webhooks to local server
stripe listen --forward-to localhost:3000/api/billing/webhook

# This will output a webhook signing secret (whsec_...)
# Add it to your .env as STRIPE_WEBHOOK_SECRET
```

### Trigger Test Events
```bash
# Test successful payment
stripe trigger checkout.session.completed

# Test subscription created
stripe trigger customer.subscription.created

# Test subscription canceled
stripe trigger customer.subscription.deleted
```

---

## 10. Security Best Practices

✅ **DO:**
- Always verify webhook signatures
- Use HTTPS in production
- Keep secret keys in environment variables
- Use service role key for database updates (server-side only)
- Rate limit billing endpoints
- Log events but never log full payloads or secrets

❌ **DON'T:**
- Expose Stripe secret key to frontend
- Trust client-side premium checks alone (always verify server-side)
- Skip webhook signature verification
- Store credit card data yourself (Stripe handles this)
- Use test keys in production

---

## API Endpoints

### POST /api/billing/create-checkout-session
**Auth**: Required (Bearer token)
**Returns**: `{ url: string }`
**Purpose**: Creates Stripe Checkout session for subscription purchase

### POST /api/billing/webhook
**Auth**: Stripe signature verification
**Purpose**: Handles subscription lifecycle events from Stripe

### GET /api/me
**Auth**: Required (Bearer token)
**Returns**: `{ user: {...}, premium_enabled: boolean }`
**Purpose**: Check current user's premium status

---

## Support Resources

- **Stripe Documentation**: https://stripe.com/docs
- **Stripe Testing**: https://stripe.com/docs/testing
- **Webhook Testing**: https://stripe.com/docs/webhooks/test
- **Customer Portal**: https://stripe.com/docs/billing/subscriptions/customer-portal

---

## Next Steps (Optional Enhancements)

1. **Customer Portal**: Allow users to manage subscriptions themselves
   - Stripe Dashboard → Settings → Billing → Customer Portal
   - Add link in user menu

2. **Trial Period**: Offer 7-day free trial
   - Update price in Stripe Dashboard to include trial
   - Webhook handles `trialing` status automatically

3. **Promo Codes**: Create discount codes
   - Stripe Dashboard → Products → Coupons
   - Already enabled in checkout session

4. **Email Notifications**:
   - Configure in Stripe Dashboard → Settings → Emails
   - Or implement custom emails via webhook events

5. **Usage Limits**: Track generation count per user
   - Add `generation_count` to profiles table
   - Increment on each generation
   - Reset monthly or enforce limits

---

**Your subscription paywall is now ready! 🎉**

Start the server and test the flow with Stripe test cards.
