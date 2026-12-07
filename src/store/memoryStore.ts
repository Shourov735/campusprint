import { randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import type {
  AuthUser,
  OAuthTokenRecord,
  PaymentRecord,
  PrintOption,
  PrintOrder,
  StoredUser
} from "../types/domain";

const DEFAULT_SEED_PASSWORD_HASH = bcrypt.hashSync("campusprint123", 10);

export function toAuthUser(user: StoredUser): AuthUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    rollNumber: user.rollNumber,
    googleId: user.googleId
  };
}

export const SEED_USERS: Record<string, AuthUser> = {
  "student-1609": {
    id: "student-1609",
    name: "Md Shourov",
    email: "bsse1609@iit.du.ac.bd",
    role: "STUDENT",
    rollNumber: "1609"
  },
  "student-1605": {
    id: "student-1605",
    name: "Rokib Ikbal",
    email: "bsse1605@iit.du.ac.bd",
    role: "STUDENT",
    rollNumber: "1605"
  },
  "staff-01": {
    id: "staff-01",
    name: "Campus Print Operator",
    email: "staff@campusprint.iit.du.ac.bd",
    role: "STAFF"
  },
  "admin-01": {
    id: "admin-01",
    name: "CampusPrint Admin",
    email: "admin@campusprint.iit.du.ac.bd",
    role: "ADMIN"
  }
};

function createSeedOptions(): PrintOption[] {
  const now = new Date("2026-11-01T09:00:00.000Z").toISOString();
  return [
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
  ];
}

export class MemoryStore {
  public users = new Map<string, StoredUser>();
  public oauthTokens = new Map<string, OAuthTokenRecord>();
  public oauthRefreshIndex = new Map<string, string>();
  public printOptions = new Map<string, PrintOption>();
  public orders = new Map<string, PrintOrder>();
  public paymentsByKey = new Map<string, PaymentRecord>();

  constructor() {
    this.reset();
  }

  public reset(): void {
    this.users.clear();
    this.oauthTokens.clear();
    this.oauthRefreshIndex.clear();
    this.printOptions.clear();
    this.orders.clear();
    this.paymentsByKey.clear();

    const now = new Date("2026-11-01T09:00:00.000Z").toISOString();
    for (const seed of Object.values(SEED_USERS)) {
      this.users.set(seed.id, {
        ...seed,
        passwordHash: DEFAULT_SEED_PASSWORD_HASH,
        createdAt: now
      });
    }

    for (const option of createSeedOptions()) {
      this.printOptions.set(option.id, { ...option });
    }
  }

  public findUserById(id: string): StoredUser | undefined {
    return this.users.get(id);
  }

  public findUserByEmail(email: string): StoredUser | undefined {
    const normalized = email.trim().toLowerCase();
    for (const user of this.users.values()) {
      if (user.email.toLowerCase() === normalized) {
        return user;
      }
    }
    return undefined;
  }

  public findUserByGoogleId(googleId: string): StoredUser | undefined {
    for (const user of this.users.values()) {
      if (user.googleId === googleId) {
        return user;
      }
    }
    return undefined;
  }

  public createUser(user: StoredUser): StoredUser {
    const normalized: StoredUser = { ...user, email: user.email.trim().toLowerCase() };
    this.users.set(normalized.id, normalized);
    return normalized;
  }

  public updateUser(id: string, patch: Partial<StoredUser>): StoredUser | undefined {
    const existing = this.users.get(id);
    if (!existing) {
      return undefined;
    }
    const updated: StoredUser = { ...existing, ...patch };
    this.users.set(id, updated);
    return updated;
  }

  public issueOAuthTokens(
    userId: string,
    scope = "orders:read orders:write print-options:read",
    accessTtlMs = 60 * 60 * 1000,
    refreshTtlMs = 7 * 24 * 60 * 60 * 1000
  ): OAuthTokenRecord {
    const now = Date.now();
    const record: OAuthTokenRecord = {
      accessToken: randomBytes(32).toString("hex"),
      refreshToken: randomBytes(32).toString("hex"),
      userId,
      scope,
      expiresAt: now + accessTtlMs,
      refreshExpiresAt: now + refreshTtlMs
    };
    this.oauthTokens.set(record.accessToken, record);
    this.oauthRefreshIndex.set(record.refreshToken, record.accessToken);
    return record;
  }

  public findOAuthTokenByAccess(accessToken: string): OAuthTokenRecord | undefined {
    return this.oauthTokens.get(accessToken);
  }

  public findOAuthTokenByRefresh(refreshToken: string): OAuthTokenRecord | undefined {
    const accessToken = this.oauthRefreshIndex.get(refreshToken);
    if (!accessToken) {
      return undefined;
    }
    return this.oauthTokens.get(accessToken);
  }

  public revokeOAuthToken(token: string): boolean {
    const byAccess = this.oauthTokens.get(token);
    if (byAccess) {
      byAccess.revokedAt = Date.now();
      return true;
    }
    const byRefresh = this.findOAuthTokenByRefresh(token);
    if (byRefresh) {
      byRefresh.revokedAt = Date.now();
      return true;
    }
    return false;
  }

  public revokeAllUserTokens(userId: string): void {
    const now = Date.now();
    for (const record of this.oauthTokens.values()) {
      if (record.userId === userId && !record.revokedAt) {
        record.revokedAt = now;
      }
    }
  }

  public generateId(prefix: string): string {
    return `${prefix}-${randomUUID().slice(0, 8)}`;
  }

  public generateCollectionCode(): string {
    return `CP-${Math.floor(100000 + Math.random() * 900000)}`;
  }

  public isOptionReferencedByActiveOrder(optionId: string): boolean {
    for (const order of this.orders.values()) {
      if (order.status === "CANCELLED" || order.status === "REJECTED") {
        continue;
      }
      if (order.options.some((opt) => opt.printOptionId === optionId)) {
        return true;
      }
    }
    return false;
  }
}
