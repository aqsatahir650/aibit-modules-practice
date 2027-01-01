import { BookingError, ERROR_CODES } from '../config/errorCodes.js';

export function createPackageService({ repos }) {
  async function purchasePackage(tenantId, { packageId, externalCustomerId }) {
    if (!externalCustomerId) {
      throw new BookingError(401, ERROR_CODES.UNAUTHORIZED, 'Authenticated customer required to purchase a package.');
    }
    const pkgs = await repos.packages.listPackages(tenantId, { activeOnly: true });
    const pkg = pkgs.find((p) => Number(p.id) === Number(packageId));
    if (!pkg) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Package not found.');

    const expiresAt = pkg.validity_days ? new Date(Date.now() + Number(pkg.validity_days) * 86400000) : null;
    const cpId = await repos.withTransaction((conn) =>
      repos.packages.purchaseCustomerPackage(
        tenantId,
        {
          packageId: pkg.id,
          externalCustomerId,
          totalCredits: pkg.total_credits,
          expiresAt,
        },
        conn
      )
    );
    const owned = await repos.packages.listCustomerPackages(tenantId, externalCustomerId);
    return owned.find((c) => Number(c.id) === Number(cpId));
  }

  return { purchasePackage };
}
