import express from 'express';
import jwt from 'jsonwebtoken';
import { emailQueue } from '../queues/emailQueue.js';
import prisma from '../config/prisma.js';

const router = express.Router();

// JWT Secret (fallback for local dev if not in .env)
const JWT_SECRET = process.env.JWT_SECRET || 'algorythm_super_secret_jwt_key_48h';

// Step 2: POST /api/admin/send-judge-links
router.post('/send-judge-links', async (req, res) => {
  try {
    // 1. Fetch all active judges
    const judges = await prisma.judge.findMany();

    if (judges.length === 0) {
      return res.status(404).json({ success: false, message: 'No judges found in database' });
    }

    let sentCount = 0;

    for (const judge of judges) {
      // 2. Generate JWT token (expires 48h)
      const token = jwt.sign({ judgeId: judge.id, eventId: 'event_1' }, JWT_SECRET, { expiresIn: '48h' });

      // 3. Save token to judge DB and reset tokenUsed
      await prisma.judge.update({
        where: { id: judge.id },
        data: {
          jwtToken: token,
          tokenUsed: false
        }
      });

      // 4. Build the magic link URL
      // Adjust frontend URL based on environment
      const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
      const magicLink = `${frontendUrl}/?token=${token}`; // Assuming App.jsx router picks this up on mount

      // Create a unique jobId for tracking in BullMQ and EmailLog
      const jobId = `magic_link_${judge.id}_${Date.now()}`;

      // 5. Create PENDING log in email_logs table
      await prisma.emailLog.create({
        data: {
          jobId: jobId,
          recipientId: judge.id,
          recipientEmail: judge.email,
          recipientName: judge.name,
          emailType: 'magic_link',
          status: 'PENDING'
        }
      });

      // 6. Push job to BullMQ queue
      await emailQueue.add('send_email', {
        recipientId: judge.id,
        recipientEmail: judge.email,
        recipientName: judge.name,
        emailType: 'magic_link',
        templateData: {
          judgeName: judge.name,
          magicLink: magicLink,
          expiryHours: 48
        }
      }, { jobId });

      sentCount++;
    }

    return res.status(200).json({ success: true, sentCount });

  } catch (error) {
    console.error('[AdminJudgesRoutes] Error sending judge links:', error);
    return res.status(500).json({ success: false, error: 'Failed to send magic links' });
  }
});

export default router;
