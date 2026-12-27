import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { serializeUser } from '../../services/authService.js';

const router = Router();

router.use(requireAuth, requireRole('attendee', 'club', 'admin'));

router.get('/me', (req, res) => {
  res.json({ scope: 'attendee', user: serializeUser(req.user) });
});

export default router;
