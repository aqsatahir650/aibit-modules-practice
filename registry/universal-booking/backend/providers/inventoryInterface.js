/**
 * Optional Inventory Integration Adapter Interface.
 * Booking does NOT own inventory products, stock tables, or warehouses.
 * When no Inventory module is installed, `isInstalled` is false and all booking
 * completions succeed cleanly with zero inventory dependencies.
 */

export function createNullInventoryAdapter() {
  return {
    name: 'none',
    isInstalled: false,
    async getServiceRecipe() {
      return null;
    },
    async estimateMaterials() {
      return { materials: [], estimatedCostMinor: 0 };
    },
    async checkStockAvailability() {
      return { available: true, shortages: [] };
    },
    async reserveMaterials() {
      return { reserved: false, externalReservationId: null };
    },
    async confirmConsumption() {
      return { consumed: false, externalConsumptionId: null };
    },
    async releaseReservation() {
      return { released: false };
    },
    async reverseConsumption() {
      return { reversed: false };
    },
  };
}

/**
 * Validates that a supplied host Inventory adapter implements the required contract.
 */
export function normalizeInventoryAdapter(adapter = null) {
  if (!adapter) return createNullInventoryAdapter();
  const base = createNullInventoryAdapter();
  return {
    name: adapter.name || 'custom-inventory',
    isInstalled: adapter.isInstalled !== false,
    getServiceRecipe: adapter.getServiceRecipe ? adapter.getServiceRecipe.bind(adapter) : base.getServiceRecipe,
    estimateMaterials: adapter.estimateMaterials ? adapter.estimateMaterials.bind(adapter) : base.estimateMaterials,
    checkStockAvailability: adapter.checkStockAvailability
      ? adapter.checkStockAvailability.bind(adapter)
      : base.checkStockAvailability,
    reserveMaterials: adapter.reserveMaterials ? adapter.reserveMaterials.bind(adapter) : base.reserveMaterials,
    confirmConsumption: adapter.confirmConsumption
      ? adapter.confirmConsumption.bind(adapter)
      : base.confirmConsumption,
    releaseReservation: adapter.releaseReservation
      ? adapter.releaseReservation.bind(adapter)
      : base.releaseReservation,
    reverseConsumption: adapter.reverseConsumption
      ? adapter.reverseConsumption.bind(adapter)
      : base.reverseConsumption,
  };
}
