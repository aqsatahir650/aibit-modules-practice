import {
  APPOINTMENT_STATUSES,
  TERMINAL_APPOINTMENT_STATUSES,
} from "../config/constants.js";
import { errors } from "./errors/app-error.js";

const ALLOWED: Record<string, string[]> = {
  pending: ["confirmed", "cancelled", "no_show"],
  confirmed: ["completed", "cancelled", "no_show", "pending"],
  completed: [],
  cancelled: [],
  no_show: [],
};

export function assertStatusTransition(from: string, to: string, opts?: { isAdmin?: boolean }): void {
  const current = String(from || "").toLowerCase();
  const next = String(to || "").toLowerCase();
  if (!(APPOINTMENT_STATUSES as readonly string[]).includes(next)) {
    throw errors.validation(`Invalid status: ${to}`);
  }
  if (current === next) return;
  if ((TERMINAL_APPOINTMENT_STATUSES as readonly string[]).includes(current as (typeof TERMINAL_APPOINTMENT_STATUSES)[number])) {
    throw errors.business(`Cannot change status from ${current}`);
  }
  const allowed = ALLOWED[current] ?? [];
  if (!allowed.includes(next)) {
    throw errors.business(`Cannot transition from ${current} to ${next}`);
  }
  // Customers should not set completed/no_show — callers enforce role
  if (!opts?.isAdmin && (next === "completed" || next === "no_show")) {
    throw errors.forbidden("Only staff can set this status");
  }
}

export function isTerminalStatus(status: string): boolean {
  return (TERMINAL_APPOINTMENT_STATUSES as readonly string[]).includes(
    String(status).toLowerCase() as (typeof TERMINAL_APPOINTMENT_STATUSES)[number],
  );
}
