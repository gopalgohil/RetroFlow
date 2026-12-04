import { Router } from 'express';
import roleController from '../controllers/role.controller.js';
import { protect, requireAdmin } from '../middlewares/auth.middleware.js';

const router = Router();

// Roles & Permissions is restricted to the Super Admin.
// Super Admin and every Admin they have granted access to.
router.use(protect, requireAdmin);

router.get('/catalog', roleController.getCatalog);
router.get('/', roleController.listRoles);
router.get('/:id', roleController.getRole);
router.post('/', roleController.createRole);
router.put('/:id', roleController.updateRole);
router.delete('/:id', roleController.deleteRole);

export default router;
