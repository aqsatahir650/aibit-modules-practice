import type { Knex } from "knex";

/**
 * Unpaid / pending visits often stored total_amount as pre-tax subtotal while
 * professional_data.pricing.total already includes tax. Align chargeable total
 * to the pricing snapshot. Skip $0 offer siblings and paid/refunded rows.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    UPDATE appointments
    SET total_amount = ROUND(
      CAST(JSON_UNQUOTE(JSON_EXTRACT(professional_data, '$.pricing.total')) AS DECIMAL(14, 4)),
      2
    )
    WHERE total_amount > 0.009
      AND professional_data IS NOT NULL
      AND JSON_EXTRACT(professional_data, '$.pricing.total') IS NOT NULL
      AND CAST(JSON_UNQUOTE(JSON_EXTRACT(professional_data, '$.pricing.total')) AS DECIMAL(14, 4)) > 0.009
      AND ABS(
        total_amount - CAST(JSON_UNQUOTE(JSON_EXTRACT(professional_data, '$.pricing.total')) AS DECIMAL(14, 4))
      ) > 0.05
      AND LOWER(COALESCE(payment_status, 'unpaid')) IN ('unpaid', 'pending')
  `);
}

export async function down(_knex: Knex): Promise<void> {
  // Irreversible data repair — no-op
}
