import { Router } from "express";
import type { JsonServerClient } from "../db/jsonServerClient";
import { authenticate, requireRoles } from "../middleware/auth";
import { AppError } from "../middleware/errorHandler";
import type { PrintOption } from "../types/domain";
import {
  createPrintOptionSchema,
  listPrintOptionsQuerySchema,
  patchPrintOptionSchema,
  replacePrintOptionSchema
} from "../validators/printOption.schema";

export function createPrintOptionsRouter(db: JsonServerClient): Router {
  const router = Router();

  // All print-options endpoints require a valid JWT token
  router.use(authenticate);

  // GET /api/print-options — Available to all logged-in users (USER & ADMIN)
  router.get("/", async (req, res, next) => {
    try {
      const query = listPrintOptionsQuerySchema.parse(req.query);
      let items = await db.getAll<PrintOption>("printOptions");

      if (query.category) {
        items = items.filter((opt) => opt.category === query.category);
      }
      if (query.available !== undefined) {
        items = items.filter((opt) => opt.available === query.available);
      }

      const direction = query.order === "asc" ? 1 : -1;
      items.sort((a, b) => {
        if (query.sortBy === "unitPrice") {
          return (a.unitPrice - b.unitPrice) * direction;
        }
        if (query.sortBy === "createdAt") {
          return a.createdAt.localeCompare(b.createdAt) * direction;
        }
        return a.name.localeCompare(b.name) * direction;
      });

      const total = items.length;
      const totalPages = Math.max(1, Math.ceil(total / query.limit));
      const start = (query.page - 1) * query.limit;
      const data = items.slice(start, start + query.limit);

      res.status(200).json({
        data,
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages
        }
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/print-options/:id — Available to all logged-in users (USER & ADMIN)
  router.get("/:id", async (req, res, next) => {
    try {
      const option = await db.getById<PrintOption>("printOptions", req.params.id);
      if (!option) {
        throw new AppError(404, "PRINT_OPTION_NOT_FOUND", "Print option not found.");
      }
      res.status(200).json({ data: option });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/print-options — Admin only
  router.post("/", requireRoles("ADMIN"), async (req, res, next) => {
    try {
      const input = createPrintOptionSchema.parse(req.body);
      const existingAll = await db.getAll<PrintOption>("printOptions");

      const duplicate = existingAll.find((opt) => opt.code === input.code);
      if (duplicate) {
        throw new AppError(
          409,
          "DUPLICATE_OPTION_CODE",
          `Print option with code '${input.code}' already exists.`
        );
      }

      const now = new Date().toISOString();
      const created: PrintOption = {
        id: db.generateId("opt"),
        code: input.code,
        name: input.name,
        category: input.category,
        pricingUnit: input.pricingUnit,
        unitPrice: input.unitPrice,
        available: input.available,
        ...(input.description !== undefined ? { description: input.description } : {}),
        createdAt: now,
        updatedAt: now
      };

      const saved = await db.create<PrintOption>("printOptions", created);
      res.status(201).json({ data: saved });
    } catch (err) {
      next(err);
    }
  });

  // PUT /api/print-options/:id — Admin only
  router.put("/:id", requireRoles("ADMIN"), async (req, res, next) => {
    try {
      const existing = await db.getById<PrintOption>("printOptions", req.params.id);
      if (!existing) {
        throw new AppError(404, "PRINT_OPTION_NOT_FOUND", "Print option not found.");
      }

      const input = replacePrintOptionSchema.parse(req.body);
      const allOptions = await db.getAll<PrintOption>("printOptions");
      const duplicate = allOptions.find((opt) => opt.code === input.code && opt.id !== existing.id);
      if (duplicate) {
        throw new AppError(
          409,
          "DUPLICATE_OPTION_CODE",
          `Print option with code '${input.code}' already exists.`
        );
      }

      const updated: PrintOption = {
        id: existing.id,
        code: input.code,
        name: input.name,
        category: input.category,
        pricingUnit: input.pricingUnit,
        unitPrice: input.unitPrice,
        available: input.available,
        ...(input.description !== undefined ? { description: input.description } : {}),
        createdAt: existing.createdAt,
        updatedAt: new Date().toISOString()
      };

      const saved = await db.replace<PrintOption>("printOptions", existing.id, updated);
      res.status(200).json({ data: saved });
    } catch (err) {
      next(err);
    }
  });

  // PATCH /api/print-options/:id — Admin only
  router.patch("/:id", requireRoles("ADMIN"), async (req, res, next) => {
    try {
      const existing = await db.getById<PrintOption>("printOptions", req.params.id);
      if (!existing) {
        throw new AppError(404, "PRINT_OPTION_NOT_FOUND", "Print option not found.");
      }

      const input = patchPrintOptionSchema.parse(req.body);
      if (input.code) {
        const allOptions = await db.getAll<PrintOption>("printOptions");
        const duplicate = allOptions.find(
          (opt) => opt.code === input.code && opt.id !== existing.id
        );
        if (duplicate) {
          throw new AppError(
            409,
            "DUPLICATE_OPTION_CODE",
            `Print option with code '${input.code}' already exists.`
          );
        }
      }

      const updated: PrintOption = {
        ...existing,
        ...input,
        updatedAt: new Date().toISOString()
      };

      const saved = await db.replace<PrintOption>("printOptions", existing.id, updated);
      res.status(200).json({ data: saved });
    } catch (err) {
      next(err);
    }
  });

  // DELETE /api/print-options/:id — Admin only
  router.delete("/:id", requireRoles("ADMIN"), async (req, res, next) => {
    try {
      const existing = await db.getById<PrintOption>("printOptions", req.params.id);
      if (!existing) {
        throw new AppError(404, "PRINT_OPTION_NOT_FOUND", "Print option not found.");
      }

      if (await db.isOptionReferencedByActiveOrder(existing.id)) {
        throw new AppError(
          409,
          "OPTION_IN_USE",
          "Cannot delete a print option referenced by active orders. Mark it unavailable instead."
        );
      }

      await db.delete("printOptions", existing.id);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
