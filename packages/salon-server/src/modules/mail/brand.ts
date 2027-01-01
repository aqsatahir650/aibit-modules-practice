import { env } from "../../config/env.js";

let runtimeBrandName = "";

export function setRuntimeBrandName(name: string) {
  runtimeBrandName = String(name || "").trim();
}

export function brandName() {
  return runtimeBrandName || env.SMTP_FROM_NAME || "Salon";
}
