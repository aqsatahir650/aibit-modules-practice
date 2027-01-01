import { ZodError } from "zod";
import { errors } from "../errors/app-error.js";

const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  role: "Role",
  bio: "Bio",
  salon_id: "Branch",
  salonId: "Branch",
  category_id: "Category",
  categoryIds: "Specializations",
  duration_minutes: "Duration",
  price_from: "Price",
  description: "Description",
  image_url: "Image",
  slug: "URL slug",
  email: "Email",
  password: "Password",
  nextPassword: "Password",
  title: "Title",
};

export function formatZodMessage(error: ZodError) {
  const parts = error.issues.map((issue) => {
    const key = issue.path.map(String).join(".") || "request";
    const label = FIELD_LABELS[key] ?? key.replace(/_/g, " ");
    // Avoid "Password: Password must be…" when the schema already has a full sentence.
    if (issue.message.toLowerCase().startsWith(`${String(label).toLowerCase()} `)) {
      return issue.message;
    }
    return `${label}: ${issue.message}`;
  });
  return parts.join(". ") || "Invalid request";
}

export function asZodError(error: unknown): ZodError | null {
  if (error instanceof ZodError) return error;
  const candidate = error as { name?: string; issues?: unknown; cause?: unknown };
  if (candidate?.name === "ZodError" && Array.isArray(candidate.issues)) return error as ZodError;
  if (candidate?.cause instanceof ZodError) return candidate.cause;
  const nested = candidate?.cause as { name?: string; issues?: unknown } | undefined;
  if (nested?.name === "ZodError" && Array.isArray(nested.issues)) return candidate.cause as ZodError;
  return null;
}

export function parseBody<T>(
  schema: { safeParse: (data: unknown) => { success: true; data: T } | { success: false; error: ZodError } },
  body: unknown,
): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw errors.validation(formatZodMessage(result.error), result.error.flatten());
  }
  return result.data;
}
