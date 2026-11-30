import { randomUUID } from "node:crypto";
import { AppError } from "../middleware/errorHandler";
import type { PaymentRecord, PrintOption, PrintOrder, UserRecord } from "../types/domain";

export type DbResource = "users" | "printOptions" | "orders" | "payments";

export interface DatabaseSchema {
  users: UserRecord[];
  printOptions: PrintOption[];
  orders: PrintOrder[];
  payments: PaymentRecord[];
}

export function createSeedDb(): DatabaseSchema {
  const now = "2026-11-01T09:00:00.000Z";
  return {
    users: [],
    printOptions: [
      {
        id: "opt-a4-bw",
        code: "A4_BW",
        name: "A4 Black & White",
        category: "COLOR",
        pricingUnit: "PER_PAGE",
        unitPrice: 2,
        available: true,
        description: "Standard 80gsm A4 monochrome laser print",
        createdAt: now,
        updatedAt: now
      },
      {
        id: "opt-a4-color",
        code: "A4_COLOR",
        name: "A4 Full Color",
        category: "COLOR",
        pricingUnit: "PER_PAGE",
        unitPrice: 8,
        available: true,
        description: "High-resolution A4 color print",
        createdAt: now,
        updatedAt: now
      },
      {
        id: "opt-double-sided",
        code: "DUPLEX",
        name: "Double-Sided Printing",
        category: "SIDES",
        pricingUnit: "PER_PAGE",
        unitPrice: 0.5,
        available: true,
        description: "Duplex alignment handling per page",
        createdAt: now,
        updatedAt: now
      },
      {
        id: "opt-spiral-bind",
        code: "SPIRAL_BIND",
        name: "Spiral Binding",
        category: "BINDING",
        pricingUnit: "FLAT",
        unitPrice: 35,
        available: true,
        description: "Plastic coil binding with clear front cover (per copy)",
        createdAt: now,
        updatedAt: now
      }
    ],
    orders: [],
    payments: []
  };
}

export class JsonServerClient {
  public readonly baseUrl: string;

  constructor(baseUrl?: string) {
    this.baseUrl = (baseUrl ?? process.env.JSON_SERVER_URL ?? "http://localhost:3001").replace(
      /\/+$/,
      ""
    );
  }

  private async request<T>(path: string, init?: RequestInit): Promise<Response> {
    try {
      return await fetch(`${this.baseUrl}${path}`, {
        headers: {
          "Content-Type": "application/json",
          ...(init?.headers ?? {})
        },
        ...init
      });
    } catch {
      throw new AppError(
        503,
        "DATABASE_UNAVAILABLE",
        `Could not connect to JSON Server at ${this.baseUrl}. Start it with 'npm run db'.`
      );
    }
  }

  public async getAll<T>(resource: DbResource): Promise<T[]> {
    const res = await this.request<T[]>(`/${resource}`);
    if (!res.ok) {
      throw new AppError(502, "DATABASE_ERROR", `Failed to read '${resource}' from JSON Server.`);
    }
    return (await res.json()) as T[];
  }

  public async getById<T>(resource: DbResource, id: string): Promise<T | null> {
    const res = await this.request<T>(`/${resource}/${encodeURIComponent(id)}`);
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new AppError(
        502,
        "DATABASE_ERROR",
        `Failed to fetch '${resource}/${id}' from JSON Server.`
      );
    }
    return (await res.json()) as T;
  }

  public async create<T>(resource: DbResource, payload: T): Promise<T> {
    const res = await this.request<T>(`/${resource}`, {
      method: "POST",
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      throw new AppError(502, "DATABASE_ERROR", `Failed to create record in '${resource}'.`);
    }
    return (await res.json()) as T;
  }

  public async replace<T>(resource: DbResource, id: string, payload: T): Promise<T> {
    const res = await this.request<T>(`/${resource}/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      throw new AppError(502, "DATABASE_ERROR", `Failed to update '${resource}/${id}'.`);
    }
    return (await res.json()) as T;
  }

  public async delete(resource: DbResource, id: string): Promise<void> {
    const res = await this.request<void>(`/${resource}/${encodeURIComponent(id)}`, {
      method: "DELETE"
    });
    if (!res.ok && res.status !== 404) {
      throw new AppError(502, "DATABASE_ERROR", `Failed to delete '${resource}/${id}'.`);
    }
  }

  public generateId(prefix: string): string {
    return `${prefix}-${randomUUID().slice(0, 8)}`;
  }

  public generateCollectionCode(): string {
    return `CP-${Math.floor(100000 + Math.random() * 900000)}`;
  }

  public async isOptionReferencedByActiveOrder(optionId: string): Promise<boolean> {
    const orders = await this.getAll<PrintOrder>("orders");
    return orders.some(
      (order) =>
        order.status !== "CANCELLED" &&
        order.status !== "REJECTED" &&
        order.options.some((opt) => opt.printOptionId === optionId)
    );
  }
}
