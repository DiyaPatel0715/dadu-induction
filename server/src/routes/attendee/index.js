import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { serializeUser } from '../../services/authService.js';
import registrationRoutes from './registrationRoutes.js';
import walletRoutes from './walletRoutes.js';

const router = Router();

router.use(requireAuth, requireRole('attendee', 'club', 'admin'));

router.get('/me', (req, res) => {
  res.json({ scope: 'attendee', user: serializeUser(req.user) });
});

router.use('/', walletRoutes);
router.use('/', registrationRoutes);

export default router;
