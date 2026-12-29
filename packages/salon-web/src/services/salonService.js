import { getSelectedSalonId } from "../utils/salonScope";
import { api } from "./apiClient";

export const getSalon = async (salonId = getSelectedSalonId()) => {
  try {
    if (salonId) {
      const data = await api.salon(salonId);
      return { data, error: null };
    }
    const list = await api.salons();
    return { data: list?.[0] || null, error: null };
  } catch (error) {
    return { data: null, error };
  }
};

export const getSalons = async () => {
  try {
    const data = await api.salons();
    return { data, error: null };
  } catch (error) {
    return { data: null, error };
  }
};

export const createSalon = async (salonData) => {
  try {
    const data = await apiRequestCreate(salonData);
    return { data, error: null };
  } catch (error) {
    return { data: null, error };
  }
};

async function apiRequestCreate(salonData) {
  const { apiRequest } = await import("./apiClient");
  return apiRequest("/api/v1/salons", { method: "POST", body: salonData });
}

export const updateSalon = async (id, updates) => {
  try {
    const { apiRequest } = await import("./apiClient");
    const data = await apiRequest(`/api/v1/salons/${id}`, { method: "PATCH", body: updates });
    return { data, error: null };
  } catch (error) {
    return { data: null, error };
  }
};

export const deleteSalon = async (id) => {
  try {
    const { apiRequest } = await import("./apiClient");
    await apiRequest(`/api/v1/salons/${id}`, { method: "DELETE" });
    return { error: null };
  } catch (error) {
    return { error };
  }
};
