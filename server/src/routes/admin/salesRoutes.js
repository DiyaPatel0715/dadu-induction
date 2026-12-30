import { Router } from 'express';
import { getAdminSalesOverview } from '../../services/walletService.js';

const router = Router();

router.get('/sales', async (_req, res, next) => {
  try {
    const overview = await getAdminSalesOverview();
    res.json(overview);
  } catch (err) {
    next(err);
  }
});

export default router;
