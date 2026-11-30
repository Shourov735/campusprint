import { Router } from "express";
import type { JsonServerClient } from "../db/jsonServerClient";
import { authenticate, requireRoles } from "../middleware/auth";
import { AppError } from "../middleware/errorHandler";
import { calculateOrderQuote } from "../services/pricing.service";
import { validateStatusTransition } from "../services/workflow.service";
import type { PaymentRecord, PrintOrder } from "../types/domain";
import {
  createOrderSchema,
  listOrdersQuerySchema,
  patchOrderSchema,
  payOrderSchema,
  replaceOrderSchema,
  updateOrderStatusSchema
} from "../validators/order.schema";

export function createOrdersRouter(db: JsonServerClient): Router {
  const router = Router();

  // All order endpoints require a valid JWT token
  router.use(authenticate);

  // POST /api/orders — Create a new draft PrintOrder (all logged-in users)
  router.post("/", requireRoles("USER", "ADMIN"), async (req, res, next) => {
    try {
      const input = createOrderSchema.parse(req.body);
      const user = req.user!;

      const quote = await calculateOrderQuote(
        db,
        input.optionIds,
        input.document.pageCount,
        input.copies
      );

      const now = new Date().toISOString();
      const order: PrintOrder = {
        id: db.generateId("ord"),
        studentId: user.id,
        document: {
          id: db.generateId("doc"),
          fileName: input.document.fileName,
          mimeType: input.document.mimeType,
          pageCount: input.document.pageCount,
          sizeBytes: input.document.sizeBytes
        },
        copies: input.copies,
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        status: "DRAFT",
        options: quote.options,
        totalPrice: quote.totalPrice,
        createdAt: now,
        updatedAt: now
      };

      const saved = await db.create<PrintOrder>("orders", order);
      res.status(201).json({ data: saved });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/orders — List orders with filtering, sorting, and pagination
  // Regular USER sees only their own orders; ADMIN sees all orders.
  router.get("/", requireRoles("USER", "ADMIN"), async (req, res, next) => {
    try {
      const query = listOrdersQuerySchema.parse(req.query);
      const user = req.user!;

      let items = await db.getAll<PrintOrder>("orders");

      if (user.role === "USER") {
        items = items.filter((order) => order.studentId === user.id);
      }
      if (query.status) {
        items = items.filter((order) => order.status === query.status);
      }
      if (query.search) {
        const needle = query.search.toLowerCase();
        items = items.filter(
          (order) =>
            order.document.fileName.toLowerCase().includes(needle) ||
            order.id.toLowerCase().includes(needle) ||
            (order.notes?.toLowerCase().includes(needle) ?? false)
        );
      }

      const direction = query.order === "asc" ? 1 : -1;
      items.sort((a, b) => {
        if (query.sortBy === "totalPrice") {
          return (a.totalPrice - b.totalPrice) * direction;
        }
        return a.createdAt.localeCompare(b.createdAt) * direction;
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

  // GET /api/orders/:id — Get order details and quote (USER owns order; ADMIN can view all)
  router.get("/:id", requireRoles("USER", "ADMIN"), async (req, res, next) => {
    try {
      const order = await db.getById<PrintOrder>("orders", req.params.id);
      if (!order) {
        throw new AppError(404, "ORDER_NOT_FOUND", "Print order not found.");
      }

      const user = req.user!;
      if (user.role === "USER" && order.studentId !== user.id) {
        throw new AppError(403, "FORBIDDEN", "Users can only view their own orders.");
      }

      res.status(200).json({ data: order });
    } catch (err) {
      next(err);
    }
  });

  // PUT /api/orders/:id — Full replacement of a DRAFT order (Owner USER or ADMIN)
  router.put("/:id", requireRoles("USER", "ADMIN"), async (req, res, next) => {
    try {
      const existing = await db.getById<PrintOrder>("orders", req.params.id);
      if (!existing) {
        throw new AppError(404, "ORDER_NOT_FOUND", "Print order not found.");
      }

      const user = req.user!;
      if (user.role === "USER" && existing.studentId !== user.id) {
        throw new AppError(403, "FORBIDDEN", "Users can only replace their own draft orders.");
      }
      if (existing.status !== "DRAFT") {
        throw new AppError(
          409,
          "ORDER_NOT_EDITABLE",
          `Only DRAFT orders can be replaced. Current status is '${existing.status}'.`
        );
      }

      const input = replaceOrderSchema.parse(req.body);
      const quote = await calculateOrderQuote(
        db,
        input.optionIds,
        input.document.pageCount,
        input.copies
      );

      const updated: PrintOrder = {
        ...existing,
        document: {
          id: existing.document.id,
          fileName: input.document.fileName,
          mimeType: input.document.mimeType,
          pageCount: input.document.pageCount,
          sizeBytes: input.document.sizeBytes
        },
        copies: input.copies,
        notes: input.notes,
        options: quote.options,
        totalPrice: quote.totalPrice,
        updatedAt: new Date().toISOString()
      };

      const saved = await db.replace<PrintOrder>("orders", existing.id, updated);
      res.status(200).json({ data: saved });
    } catch (err) {
      next(err);
    }
  });

  // PATCH /api/orders/:id — Partial edit of a DRAFT order (Owner USER or ADMIN)
  router.patch("/:id", requireRoles("USER", "ADMIN"), async (req, res, next) => {
    try {
      const existing = await db.getById<PrintOrder>("orders", req.params.id);
      if (!existing) {
        throw new AppError(404, "ORDER_NOT_FOUND", "Print order not found.");
      }

      const user = req.user!;
      if (user.role === "USER" && existing.studentId !== user.id) {
        throw new AppError(403, "FORBIDDEN", "Users can only edit their own draft orders.");
      }
      if (existing.status !== "DRAFT") {
        throw new AppError(
          409,
          "ORDER_NOT_EDITABLE",
          `Only DRAFT orders can be edited. Current status is '${existing.status}'.`
        );
      }

      const input = patchOrderSchema.parse(req.body);
      const mergedDocument = {
        ...existing.document,
        ...(input.document ?? {})
      };
      const mergedCopies = input.copies ?? existing.copies;
      const optionIds = input.optionIds ?? existing.options.map((opt) => opt.printOptionId);

      const quote = await calculateOrderQuote(
        db,
        optionIds,
        mergedDocument.pageCount,
        mergedCopies
      );

      const updated: PrintOrder = {
        ...existing,
        document: mergedDocument,
        copies: mergedCopies,
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        options: quote.options,
        totalPrice: quote.totalPrice,
        updatedAt: new Date().toISOString()
      };

      const saved = await db.replace<PrintOrder>("orders", existing.id, updated);
      res.status(200).json({ data: saved });
    } catch (err) {
      next(err);
    }
  });

  // PATCH /api/orders/:id/status — Role-authorized PrintOrder status transition
  router.patch("/:id/status", requireRoles("USER", "ADMIN"), async (req, res, next) => {
    try {
      const existing = await db.getById<PrintOrder>("orders", req.params.id);
      if (!existing) {
        throw new AppError(404, "ORDER_NOT_FOUND", "Print order not found.");
      }

      const user = req.user!;
      if (user.role === "USER" && existing.studentId !== user.id) {
        throw new AppError(403, "FORBIDDEN", "Users can only update their own orders.");
      }

      const input = updateOrderStatusSchema.parse(req.body);
      validateStatusTransition(existing.status, input.status, user.role, input.rejectionReason);

      const updated: PrintOrder = {
        ...existing,
        status: input.status,
        ...(input.status === "REJECTED" && input.rejectionReason
          ? { rejectionReason: input.rejectionReason }
          : {}),
        ...(input.status === "READY" && !existing.collectionCode
          ? { collectionCode: db.generateCollectionCode() }
          : {}),
        updatedAt: new Date().toISOString()
      };

      const saved = await db.replace<PrintOrder>("orders", existing.id, updated);
      res.status(200).json({ data: saved });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/orders/:id/pay — Idempotent sandbox payment verification (AWAITING_PAYMENT -> PAID)
  router.post("/:id/pay", requireRoles("USER", "ADMIN"), async (req, res, next) => {
    try {
      const existing = await db.getById<PrintOrder>("orders", req.params.id);
      if (!existing) {
        throw new AppError(404, "ORDER_NOT_FOUND", "Print order not found.");
      }

      const user = req.user!;
      if (user.role === "USER" && existing.studentId !== user.id) {
        throw new AppError(403, "FORBIDDEN", "Users can only pay for their own orders.");
      }

      const input = payOrderSchema.parse(req.body);
      const idempotencyKey =
        req.header("idempotency-key")?.trim() || `${existing.id}:${input.transactionId}`;

      // Idempotent replay handling via JSON Server payments collection
      const allPayments = await db.getAll<PaymentRecord>("payments");
      const existingPayment = allPayments.find(
        (payment) => payment.idempotencyKey === idempotencyKey && payment.orderId === existing.id
      );

      if (existingPayment) {
        res.status(200).json({
          data: existing,
          payment: existingPayment,
          idempotent: true
        });
        return;
      }

      if (existing.status !== "AWAITING_PAYMENT") {
        throw new AppError(
          409,
          "INVALID_PAYMENT_STATE",
          `Order must be in AWAITING_PAYMENT status to be paid. Current status is '${existing.status}'.`
        );
      }

      if (input.amount !== undefined && Math.abs(input.amount - existing.totalPrice) > 0.001) {
        throw new AppError(
          400,
          "PAYMENT_AMOUNT_MISMATCH",
          `Payment amount (${input.amount}) does not match order quote (${existing.totalPrice}).`
        );
      }

      const now = new Date().toISOString();
      const payment: PaymentRecord = {
        id: db.generateId("pay"),
        orderId: existing.id,
        provider: input.provider,
        transactionId: input.transactionId,
        idempotencyKey,
        amount: existing.totalPrice,
        status: "VERIFIED",
        verifiedAt: now
      };

      const savedPayment = await db.create<PaymentRecord>("payments", payment);

      const updated: PrintOrder = {
        ...existing,
        status: "PAID",
        payment: savedPayment,
        updatedAt: now
      };

      const savedOrder = await db.replace<PrintOrder>("orders", existing.id, updated);

      res.status(200).json({
        data: savedOrder,
        payment: savedPayment,
        idempotent: false
      });
    } catch (err) {
      next(err);
    }
  });

  // DELETE /api/orders/:id — Delete a DRAFT order (Owner USER or ADMIN)
  router.delete("/:id", requireRoles("USER", "ADMIN"), async (req, res, next) => {
    try {
      const existing = await db.getById<PrintOrder>("orders", req.params.id);
      if (!existing) {
        throw new AppError(404, "ORDER_NOT_FOUND", "Print order not found.");
      }

      const user = req.user!;
      if (user.role === "USER" && existing.studentId !== user.id) {
        throw new AppError(403, "FORBIDDEN", "Users can only delete their own draft orders.");
      }
      if (existing.status !== "DRAFT") {
        throw new AppError(
          409,
          "ORDER_NOT_DELETABLE",
          `Only DRAFT orders can be deleted. Current status is '${existing.status}'.`
        );
      }

      await db.delete("orders", existing.id);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
