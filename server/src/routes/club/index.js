import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { serializeUser } from '../../services/authService.js';
import bookingRoutes from './bookingRoutes.js';

const router = Router();

router.use(requireAuth, requireRole('club', 'admin'));

router.get('/me', (req, res) => {
  res.json({ scope: 'club', user: serializeUser(req.user) });
});

router.use('/', bookingRoutes);

export default router;
