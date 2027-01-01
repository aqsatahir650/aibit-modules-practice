import { createMysqlHelpers } from './mysqlClient.js';
import { createCoreRepository } from './coreRepository.js';
import { createBranchRepository } from './branchRepository.js';
import { createCatalogRepository } from './catalogRepository.js';
import { createStaffRepository } from './staffRepository.js';
import { createResourceRepository } from './resourceRepository.js';
import { createBookingRepository } from './bookingRepository.js';
import { createOptionalFeatureRepositories } from './optionalFeatureRepositories.js';
import { createAdvancedRepositories } from './advancedRepositories.js';

export function createMysqlRepositories({ pool, tablePrefix = 'booking_' }) {
  const helpers = createMysqlHelpers(pool, tablePrefix);
  const optional = createOptionalFeatureRepositories(helpers);
  const advanced = createAdvancedRepositories(helpers);

  return {
    withTransaction: helpers.withTransaction,
    core: createCoreRepository(helpers),
    branch: createBranchRepository(helpers),
    catalog: createCatalogRepository(helpers),
    staff: createStaffRepository(helpers),
    resource: createResourceRepository(helpers),
    booking: createBookingRepository(helpers),
    ...optional,
    ...advanced,
  };
}
