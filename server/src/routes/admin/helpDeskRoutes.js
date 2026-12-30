import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import {
  createHelpDeskDepartment,
  deleteHelpDeskDepartment,
  listHelpDeskDepartments,
  updateHelpDeskDepartment,
} from '../../services/helpDeskService.js';

const router = Router();

const contactItemSchema = z.object({
  role: z.string().trim().max(80).optional().default(''),
  name: z.string().trim().max(120).optional().default(''),
  phone: z.string().trim().max(32).optional().default(''),
});

const createSchema = z.object({
  code: z.string().trim().min(2).max(32),
  fullName: z.string().trim().max(120).optional().default(''),
  clubId: z.string().uuid().optional().nullable(),
  gBlockRoom: z.string().trim().max(32).optional().nullable().default(''),
  stuccanName: z.string().trim().max(120).optional().default(''),
  stuccanPhone: z.string().trim().max(32).optional().default(''),
  contactLabel: z.string().trim().max(80).optional().default('StuCCAN Contact'),
  contacts: z.array(contactItemSchema).max(20).optional().default([]),
  notes: z.string().trim().max(300).optional().default(''),
  confirmShared: z.boolean().optional().default(false),
});

const updateSchema = z.object({
  code: z.string().trim().min(2).max(32).optional(),
  fullName: z.string().trim().max(120).optional(),
  clubId: z.string().uuid().optional().nullable(),
  gBlockRoom: z.string().trim().max(32).optional().nullable(),
  stuccanName: z.string().trim().max(120).optional(),
  stuccanPhone: z.string().trim().max(32).optional(),
  contactLabel: z.string().trim().max(80).optional(),
  contacts: z.array(contactItemSchema).max(20).optional(),
  notes: z.string().trim().max(300).optional(),
  confirmShared: z.boolean().optional().default(false),
});

router.get('/help-desk', async (_req, res, next) => {
  try {
    const departments = await listHelpDeskDepartments();
    res.json({ departments });
  } catch (err) {
    next(err);
  }
});

router.post('/help-desk', validate(createSchema), async (req, res, next) => {
  try {
    const department = await createHelpDeskDepartment({
      ...req.body,
      adminUserId: req.user.id,
    });
    res.status(201).json({ department });
  } catch (err) {
    next(err);
  }
});

router.patch('/help-desk/:id', validate(updateSchema), async (req, res, next) => {
  try {
    const department = await updateHelpDeskDepartment({
      id: req.params.id,
      ...req.body,
      adminUserId: req.user.id,
    });
    res.json({ department });
  } catch (err) {
    next(err);
  }
});

router.delete('/help-desk/:id', async (req, res, next) => {
  try {
    const deleted = await deleteHelpDeskDepartment(req.params.id);
    res.json({ deleted });
  } catch (err) {
    next(err);
  }
});

export default router;
