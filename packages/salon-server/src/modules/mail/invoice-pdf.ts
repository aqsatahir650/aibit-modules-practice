import PDFDocument from "pdfkit";
import { formatMoneyAmount, normalizeCurrencyCode } from "./currency-format.js";

export type InvoiceLine = {
  label: string;
  amountUsd: number;
  note?: string;
  /** When true, shown on the invoice but excluded from the bottom Total. */
  excludeFromTotal?: boolean;
};

export type InvoiceVisitSection = {
  title: string;
  subtitle?: string;
  services?: Array<{ name: string; amountUsd?: number | null }>;
  lines: InvoiceLine[];
  visitTotal: number;
};

export type InvoicePdfInput = {
  title: string;
  invoiceLabel: string;
  salonName: string;
  salonLocation?: string | null;
  /** ISO currency code from the branch salon (e.g. PKR, USD). */
  currency?: string | null;
  customerName: string;
  customerEmail?: string | null;
  referenceId?: string | null;
  paymentReference?: string | null;
  appointmentDate?: string | null;
  appointmentTime?: string | null;
  paymentMethod?: string | null;
  paymentStatus?: string | null;
  services?: Array<{ name: string; amountUsd?: number | null }>;
  visits?: Array<{ label: string }>;
  /** Per-visit Sub Total + Tax + Visit total (multi-day / package). */
  visitSections?: InvoiceVisitSection[];
  lines: InvoiceLine[];
  /** Bottom total label (default: Total). */
  totalLabel?: string;
  /** When set, used as bottom total instead of summing lines. */
  explicitTotal?: number | null;
  notes?: string[];
  issuedAt?: Date;
};

type PdfDoc = InstanceType<typeof PDFDocument>;

/**
 * Generate a branded invoice PDF.
 * Layout is always a single left-aligned vertical column (safe for 1–N visits).
 */
export async function buildInvoicePdf(input: InvoicePdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 48 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const primary = "#6D28D9";
    const muted = "#6b7280";
    const text = "#111827";
    const rule = "#E5E7EB";
    const left = doc.page.margins.left;
    const right = doc.page.width - doc.page.margins.right;
    const contentW = right - left;
    const amountW = 110;
    const labelW = contentW - amountW;
    const bottomLimit = doc.page.height - doc.page.margins.bottom - 48;
    const currency = normalizeCurrencyCode(input.currency);
    const money = (n: number) => formatMoneyAmount(n, currency);
    const hasVisitSections = Boolean(input.visitSections?.length);
    const issued = input.issuedAt || new Date();

    /** Always restart drawing from the left margin on the current Y. */
    const resetX = () => {
      doc.x = left;
    };

    const ensureSpace = (needed: number) => {
      if (doc.y + needed <= bottomLimit) return;
      doc.addPage();
      doc.x = left;
      doc.y = doc.page.margins.top;
    };

    const drawRule = () => {
      resetX();
      const y = doc.y;
      doc
        .moveTo(left, y)
        .lineTo(right, y)
        .strokeColor(rule)
        .lineWidth(0.8)
        .stroke();
      doc.y = y + 8;
      resetX();
    };

    /** Label left + amount right on one row; cursor returns to left. */
    const drawMoneyRow = (
      label: string,
      amount: number,
      opts?: { bold?: boolean; color?: string; size?: number },
    ) => {
      ensureSpace(16);
      const y = doc.y;
      const size = opts?.size ?? 9;
      const color = opts?.color ?? text;
      doc.font(opts?.bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).fillColor(color);
      doc.text(label, left, y, { width: labelW, align: "left", lineBreak: false });
      doc.text(money(amount), left + labelW, y, {
        width: amountW,
        align: "right",
        lineBreak: false,
      });
      doc.y = y + size + 5;
      resetX();
    };

    const drawLeftText = (
      value: string,
      opts?: { bold?: boolean; color?: string; size?: number; indent?: number },
    ) => {
      ensureSpace((opts?.size ?? 10) + 6);
      resetX();
      const x = left + (opts?.indent ?? 0);
      doc
        .font(opts?.bold ? "Helvetica-Bold" : "Helvetica")
        .fontSize(opts?.size ?? 10)
        .fillColor(opts?.color ?? text)
        .text(value, x, doc.y, {
          width: contentW - (opts?.indent ?? 0),
          align: "left",
        });
      resetX();
    };

    // —— Header ——
    resetX();
    drawLeftText(input.salonName || "Salon", { bold: true, color: primary, size: 18 });
    drawLeftText(
      input.salonName + (input.salonLocation ? ` · ${input.salonLocation}` : ""),
      { color: muted, size: 9 },
    );
    doc.moveDown(0.6);
    drawLeftText(input.title, { bold: true, size: 14, color: text });
    drawLeftText(
      `${input.invoiceLabel} · ${currency} · Issued ${issued.toISOString().slice(0, 10)}`,
      { color: muted, size: 9 },
    );

    doc.moveDown(0.7);
    drawLeftText("Bill to", { bold: true, size: 10 });
    drawLeftText(input.customerName || "Customer", { size: 10 });
    if (input.customerEmail) {
      drawLeftText(String(input.customerEmail), { color: muted, size: 9 });
    }

    doc.moveDown(0.45);
    const meta: Array<[string, string]> = [];
    if (input.referenceId && !hasVisitSections) {
      meta.push(["Booking ref", String(input.referenceId)]);
    }
    if (input.paymentReference) meta.push(["Payment ref", String(input.paymentReference)]);
    if (input.appointmentDate && !hasVisitSections) {
      meta.push([
        "Date / time",
        `${input.appointmentDate}${input.appointmentTime ? ` at ${String(input.appointmentTime).slice(0, 5)}` : ""}`,
      ]);
    }
    if (input.paymentMethod) meta.push(["Payment method", String(input.paymentMethod)]);
    if (input.paymentStatus) meta.push(["Payment status", String(input.paymentStatus)]);

    for (const [k, v] of meta) {
      ensureSpace(14);
      resetX();
      const y = doc.y;
      doc.font("Helvetica").fontSize(9).fillColor(muted).text(`${k}: `, left, y, {
        continued: true,
        lineBreak: false,
      });
      doc.fillColor(text).text(String(v), { lineBreak: false });
      doc.y = y + 12;
      resetX();
    }

    // —— Body ——
    if (hasVisitSections) {
      doc.moveDown(0.55);
      drawLeftText("Visits", { bold: true, size: 11 });
      drawLeftText("Each visit: Subtotal − Discount + Tax = Visit total", {
        color: muted,
        size: 8,
      });

      for (let i = 0; i < input.visitSections!.length; i++) {
        const section = input.visitSections![i]!;
        // Estimate block height ~ title + services + 3 rows
        const approx =
          36 + (section.services?.length || 0) * 12 + (section.lines?.length || 0) * 14 + 20;
        ensureSpace(approx);
        doc.moveDown(0.45);
        drawRule();
        drawLeftText(section.title, { bold: true, color: primary, size: 10 });
        if (section.subtitle) {
          drawLeftText(section.subtitle, { color: muted, size: 8 });
        }
        if (section.services?.length) {
          for (const s of section.services) {
            const name = s.name || "Service";
            const amt =
              s.amountUsd != null && Number.isFinite(Number(s.amountUsd))
                ? Number(s.amountUsd)
                : null;
            if (amt != null) drawMoneyRow(`• ${name}`, amt, { size: 9, color: text });
            else drawLeftText(`• ${name}`, { size: 9, indent: 0 });
          }
        }
        for (const line of section.lines) {
          drawMoneyRow(line.label, line.amountUsd, { size: 9 });
        }
        drawMoneyRow("Visit total", section.visitTotal, {
          bold: true,
          color: primary,
          size: 10,
        });
        resetX();
      }

      // One overall total only — no repeated per-visit list.
      doc.moveDown(0.55);
      drawRule();
      drawLeftText("Overall multi-day total", { bold: true, size: 11 });
      drawLeftText("Sum of all visit totals above", { color: muted, size: 8 });
      doc.moveDown(0.25);

      // Cancellation / settlement rows (fee kept + refund) — same as email breakdown.
      // Visit sections alone used to skip these and only print Settlement total.
      const settlementLines = (input.lines || []).filter((l) => !l.excludeFromTotal);
      if (settlementLines.length) {
        doc.moveDown(0.35);
        drawRule();
        drawLeftText("Payment breakdown", { bold: true, size: 11 });
        doc.moveDown(0.2);
        for (const line of settlementLines) {
          drawMoneyRow(line.label, line.amountUsd, {
            size: 10,
            bold: /refund/i.test(line.label),
            color: /refund/i.test(line.label) ? primary : text,
          });
          if (line.note) drawLeftText(line.note, { color: muted, size: 8 });
        }
      }
    } else {
      if (input.services?.length) {
        doc.moveDown(0.55);
        drawLeftText("Services", { bold: true, size: 11 });
        for (const s of input.services) {
          const name = s.name || "Service";
          const amt =
            s.amountUsd != null && Number.isFinite(Number(s.amountUsd))
              ? Number(s.amountUsd)
              : null;
          if (amt != null) drawMoneyRow(`• ${name}`, amt, { size: 9 });
          else drawLeftText(`• ${name}`, { size: 9 });
        }
      }

      if (input.visits?.length) {
        doc.moveDown(0.45);
        drawLeftText("Visits", { bold: true, size: 11 });
        for (const v of input.visits) {
          drawLeftText(`• ${v.label}`, { size: 9 });
        }
      }

      if (input.lines?.length) {
        doc.moveDown(0.55);
        drawRule();
        drawLeftText("Summary", { bold: true, size: 11 });
        doc.moveDown(0.2);
        for (const line of input.lines) {
          if (line.excludeFromTotal) continue;
          drawMoneyRow(line.label, line.amountUsd, { size: 10 });
          if (line.note) drawLeftText(line.note, { color: muted, size: 8 });
        }
      }
    }

    const net =
      input.explicitTotal != null && Number.isFinite(Number(input.explicitTotal))
        ? Number(input.explicitTotal)
        : input.lines.reduce(
            (sum, l) => (l.excludeFromTotal ? sum : sum + (Number(l.amountUsd) || 0)),
            0,
          );

    ensureSpace(36);
    drawRule();
    drawMoneyRow(input.totalLabel || "Total", net, {
      bold: true,
      color: primary,
      size: 12,
    });
    resetX();

    if (input.notes?.length) {
      doc.moveDown(0.7);
      drawLeftText("Notes", { bold: true, size: 9, color: muted });
      for (const n of input.notes) {
        drawLeftText(`• ${n}`, { size: 8, color: muted });
      }
    }

    doc.moveDown(1);
    drawLeftText(
      `Thank you for choosing ${input.salonName || "Salon"}. This invoice was generated automatically.`,
      { size: 8, color: muted },
    );

    doc.end();
  });
}
