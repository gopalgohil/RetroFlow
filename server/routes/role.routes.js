import { Router } from 'express';
import roleController from '../controllers/role.controller.js';
import { protect, requireAdmin } from '../middlewares/auth.middleware.js';

const router = Router();

// Any signed-in user may read the roles that can be assigned (for role dropdowns).
router.get('/assignable', protect, roleController.listAssignable);

// Managing roles & permissions is restricted to Workspace Admins.
router.use(protect, requireAdmin);

router.get('/catalog', roleController.getCatalog);
router.get('/', roleController.listRoles);
router.get('/audit-log', roleController.listAuditLog);
router.get('/:id', roleController.getRole);
router.post('/', roleController.createRole);
router.put('/:id', roleController.updateRole);
router.delete('/:id', roleController.deleteRole);

export default router;
