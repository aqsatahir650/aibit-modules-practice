export class TenantController {
  constructor({ tenantService }) {
    this.tenantService = tenantService;
  }

  list = async (req, res, next) => {
    try {
      const tenants = await this.tenantService.listUserTenants(req.auth.userId);
      res.json({ success: true, data: { tenants, activeTenantId: req.auth.tenantId } });
    } catch (err) {
      next(err);
    }
  };

  create = async (req, res, next) => {
    try {
      const org = await this.tenantService.createOrganization(req.auth.userId, req.body || {});
      res.status(201).json({ success: true, data: { tenant: org } });
    } catch (err) {
      next(err);
    }
  };

  listMembers = async (req, res, next) => {
    try {
      const tenantId = req.params.tenantId;
      const members = await this.tenantService.listMembers(req.auth.userId, tenantId);
      res.json({ success: true, data: { tenantId, members } });
    } catch (err) {
      next(err);
    }
  };

  switchTenant = async (req, res, next) => {
    try {
      const membership = await this.tenantService.switchActiveTenant(
        req.auth.userId,
        req.auth.sessionId,
        req.params.tenantId,
      );
      res.json({ success: true, data: { activeTenant: membership } });
    } catch (err) {
      next(err);
    }
  };
}
