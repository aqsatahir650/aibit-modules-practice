import { getSelectedSalonId, preferLocationRows } from "../utils/salonScope";
import { api } from "./apiClient";

export const getServices = async () => {
  try {
    const data = await api.services(getSelectedSalonId() || undefined);
    return { data: preferLocationRows(data), error: null };
  } catch (error) {
    return { data: null, error };
  }
};

export const getServicesByCategory = async (categoryId) => {
  try {
    const { data } = await getServices();
    return {
      data: (data || []).filter((row) => String(row.category_id) === String(categoryId)),
      error: null,
    };
  } catch (error) {
    return { data: null, error };
  }
};

export const getServiceById = async (id) => {
  try {
    const { data } = await getServices();
    return { data: (data || []).find((row) => row.id === id) || null, error: null };
  } catch (error) {
    return { data: null, error };
  }
};

export const createService = async () => ({ data: null, error: new Error("Customers cannot create services") });
export const updateService = async () => ({ data: null, error: new Error("Customers cannot update services") });
export const deleteService = async () => ({ error: new Error("Customers cannot delete services") });
export const deactivateService = async () => ({ data: null, error: new Error("Customers cannot deactivate services") });

export const searchServices = async (searchTerm) => {
  try {
    const { data } = await getServices();
    const term = String(searchTerm || "").toLowerCase();
    return { data: (data || []).filter((row) => String(row.name || "").toLowerCase().includes(term)), error: null };
  } catch (error) {
    return { data: null, error };
  }
};
