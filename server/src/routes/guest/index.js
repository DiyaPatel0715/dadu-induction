import { Router } from 'express';

const router = Router();

// Token-based guest invitation/pass endpoints are mounted here in Stage 6.
router.get('/health', (_req, res) => {
  res.json({ scope: 'guest', status: 'ok', message: 'Guest invite endpoints arrive in Stage 6.' });
});

export default router;
