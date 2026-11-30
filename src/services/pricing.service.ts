import type { JsonServerClient } from "../db/jsonServerClient";
import { AppError } from "../middleware/errorHandler";
import type { OrderOptionSnapshot, PrintOption } from "../types/domain";

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface CalculatedQuote {
  options: OrderOptionSnapshot[];
  totalPrice: number;
}

/**
 * Resolves selected PrintOptions from JSON Server, verifies availability,
 * and calculates an immutable quote snapshot for a PrintOrder.
 */
export async function calculateOrderQuote(
  db: JsonServerClient,
  optionIds: string[],
  pageCount: number,
  copies: number
): Promise<CalculatedQuote> {
  const snapshots: OrderOptionSnapshot[] = [];
  let total = 0;

  for (const optionId of optionIds) {
    const option = await db.getById<PrintOption>("printOptions", optionId);
    if (!option) {
      throw new AppError(400, "INVALID_PRINT_OPTION", `Print option '${optionId}' does not exist.`);
    }
    if (!option.available) {
      throw new AppError(
        409,
        "OPTION_UNAVAILABLE",
        `Print option '${option.name}' is currently unavailable.`
      );
    }

    const lineTotal =
      option.pricingUnit === "PER_PAGE"
        ? roundCurrency(option.unitPrice * pageCount * copies)
        : roundCurrency(option.unitPrice * copies);

    snapshots.push({
      printOptionId: option.id,
      code: option.code,
      name: option.name,
      category: option.category,
      pricingUnit: option.pricingUnit,
      unitPrice: option.unitPrice,
      lineTotal
    });
    total = roundCurrency(total + lineTotal);
  }

  return {
    options: snapshots,
    totalPrice: total
  };
}
