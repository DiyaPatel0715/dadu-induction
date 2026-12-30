import { Router } from 'express';
import { listHelpDeskDepartments } from '../../services/helpDeskService.js';

const router = Router();

// Read-only for club (and admin) accounts — enforced by parent club router RBAC.
router.get('/help-desk', async (_req, res, next) => {
  try {
    const departments = await listHelpDeskDepartments();
    res.json({ departments });
  } catch (err) {
    next(err);
  }
});

export default router;
