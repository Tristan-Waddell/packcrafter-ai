import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { waitlistDb } from '../lib/neon';

const router = Router();

const WaitlistRequestSchema = z.object({
  email: z.string().trim().email().max(254),
});

router.post('/', async (req: Request, res: Response) => {
  const validation = WaitlistRequestSchema.safeParse(req.body);

  if (!validation.success) {
    res.status(400).json({
      success: false,
      error: 'Please enter a valid email address.',
    });
    return;
  }

  const email = validation.data.email.toLowerCase();

  try {
    await waitlistDb`
      INSERT INTO waitlist (email, source)
      VALUES (${email}, 'coming-soon-landing')
      ON CONFLICT (email) DO NOTHING
    `;

    // Use the same response for new and existing addresses to avoid account enumeration.
    res.status(200).json({
      success: true,
      message: "You're on the list. We'll email you when PackCrafter is ready.",
    });
  } catch (error) {
    console.error(
      '[Waitlist] Signup failed:',
      error instanceof Error ? error.message : 'Unknown database error'
    );
    res.status(503).json({
      success: false,
      error: 'We could not save your email right now. Please try again shortly.',
    });
  }
});

export default router;
