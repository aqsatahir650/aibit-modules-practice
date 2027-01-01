import express from 'express';
import { buildCustomerRouter } from './customerRoutes.js';
import { buildAdminRouter } from './adminRoutes.js';

/**
 * Combined Universal Auth Express router composing separately protected
 * customer and administrative routers.
 */
export function buildAuthRouter(deps) {
  const router = express.Router();
  const customerRouter = buildCustomerRouter(deps);
  const adminRouter = buildAdminRouter(deps);

  router.use(customerRouter);
  router.use(adminRouter);

  return router;
}

export { buildCustomerRouter, buildAdminRouter };
