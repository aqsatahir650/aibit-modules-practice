import { getSelectedSalonId, preferLocationRows } from "../utils/salonScope";
import { api } from "./apiClient";

export const getCategories = async () => {
  try {
    const data = await api.categories(getSelectedSalonId() || undefined);
    return { data: preferLocationRows(data), error: null };
  } catch (error) {
    return { data: null, error };
  }
};

export const getCategoryById = async (id) => {
  try {
    const { data } = await getCategories();
    return { data: (data || []).find((row) => row.id === id) || null, error: null };
  } catch (error) {
    return { data: null, error };
  }
};

export const createCategory = async (categoryData) => {
  try {
    const data = await apiRequestWrite("/api/v1/categories", "POST", {
      ...categoryData,
      salonId: categoryData.salonId || categoryData.salon_id || getSelectedSalonId() || undefined,
    });
    return { data, error: null };
  } catch (error) {
    return { data: null, error };
  }
};

export const updateCategory = async (id, updates) => {
  try {
    const data = await apiRequestWrite(`/api/v1/categories/${id}`, "PATCH", updates);
    return { data, error: null };
  } catch (error) {
    return { data: null, error };
  }
};

export const deleteCategory = async (id) => {
  try {
    await apiRequestWrite(`/api/v1/categories/${id}`, "DELETE");
    return { error: null };
  } catch (error) {
    return { error };
  }
};

async function apiRequestWrite(path, method, body) {
  const { apiRequest } = await import("./apiClient");
  return apiRequest(path, { method, body });
}
