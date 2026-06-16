import express from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../config/prisma.js';

const router = express.Router();

// JWT Secret (fallback for local dev if not in .env)
const JWT_SECRET = process.env.JWT_SECRET || 'algorythm_super_secret_jwt_key_48h';

// GET /api/judge/verify?token=xxx
router.get('/verify', async (req, res) => {
  try {
    const { token } = req.query;

    if (!token) {
      return res.status(400).json({ success: false, detail: 'Token is required' });
    }

    // 1. Decode JWT signature
    let decoded;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch (err) {
      return res.status(401).json({ success: false, detail: err.name === 'TokenExpiredError' ? 'Link expired' : 'Invalid or tampered link' });
    }

    const { judgeId } = decoded;

    // 2. Check DB
    const judge = await prisma.judge.findUnique({
      where: { id: judgeId }
    });

    if (!judge) {
      return res.status(404).json({ success: false, detail: 'Judge not found' });
    }

    // 3. Verify if token was already used or doesn't match
    if (judge.tokenUsed || judge.jwtToken !== token) {
      // Return 409 Conflict for "Already Used" based on frontend expectation
      return res.status(409).json({ success: false, detail: 'Link already used' });
    }

    // 4. Update DB to mark token as used
    await prisma.judge.update({
      where: { id: judgeId },
      data: {
        tokenUsed: true
      }
    });

    // 5. Return success and sessionToken
    return res.status(200).json({ 
      success: true, 
      sessionToken: token, 
      judgeName: judge.name 
    });

  } catch (error) {
    console.error('[JudgeAuthRoutes] Error verifying token:', error);
    return res.status(500).json({ success: false, detail: 'Internal server error' });
  }
});

export default router;
