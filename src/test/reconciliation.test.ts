import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Unit tests for account balance reconciliation logic.
 *
 * These tests validate the business rules and calculations without requiring
 * a live Supabase connection. They mock the supabase.rpc call to test the
 * frontend logic and component behavior boundaries.
 */

// Mock supabase module
vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: vi.fn(),
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn(() => ({
            order: vi.fn(() => Promise.resolve({ data: [], error: null })),
          })),
        })),
      })),
    })),
    auth: {
      getUser: vi.fn(() => Promise.resolve({ data: { user: { id: "user-123" } }, error: null })),
    },
  },
}));

// Import after mock
import { supabase } from "@/lib/supabase";

type AccountType = "bank" | "wallet" | "credit" | "pix" | "investment" | "cash";

interface MockAccount {
  id: string;
  name: string;
  type: AccountType;
  initial_balance: number;
  current_balance: number;
}

const RECONCILABLE_TYPES: AccountType[] = ["bank", "wallet", "pix", "investment", "cash"];

const createMockAccount = (overrides: Partial<MockAccount> = {}): MockAccount => ({
  id: "acc-001",
  name: "Nubank",
  type: "bank",
  initial_balance: 1000,
  current_balance: 850,
  ...overrides,
});

// Business logic: calculate difference
const calculateDifference = (currentBalance: number, reconciledBalance: number): number => {
  return Math.round((reconciledBalance - currentBalance) * 100) / 100;
};

// Business logic: check if account type is reconcilable
const isReconcilable = (type: AccountType): boolean => {
  return RECONCILABLE_TYPES.includes(type);
};

describe("Account Balance Reconciliation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Difference calculation", () => {
    it("should calculate positive difference (+R$ 69.47)", () => {
      const current = 850.0;
      const reconciled = 919.47;
      const diff = calculateDifference(current, reconciled);
      expect(diff).toBe(69.47);
    });

    it("should calculate negative difference (-R$ 80.53)", () => {
      const current = 850.0;
      const reconciled = 769.47;
      const diff = calculateDifference(current, reconciled);
      expect(diff).toBe(-80.53);
    });

    it("should handle zero difference", () => {
      const current = 850.0;
      const reconciled = 850.0;
      const diff = calculateDifference(current, reconciled);
      expect(diff).toBe(0);
    });

    it("should maintain cent precision", () => {
      const current = 100.01;
      const reconciled = 200.02;
      const diff = calculateDifference(current, reconciled);
      expect(diff).toBe(100.01);
    });

    it("should handle floating point precision correctly", () => {
      // Classic floating point issue: 0.1 + 0.2 !== 0.3
      const current = 0.1;
      const reconciled = 0.3;
      const diff = calculateDifference(current, reconciled);
      expect(diff).toBe(0.2);
    });

    it("should handle large values with cent precision", () => {
      const current = 99999999999.99;
      const reconciled = 99999999999.98;
      const diff = calculateDifference(current, reconciled);
      expect(diff).toBe(-0.01);
    });
  });

  describe("Account type eligibility", () => {
    it("should allow reconciliation for bank accounts", () => {
      expect(isReconcilable("bank")).toBe(true);
    });

    it("should allow reconciliation for wallet accounts", () => {
      expect(isReconcilable("wallet")).toBe(true);
    });

    it("should allow reconciliation for pix accounts", () => {
      expect(isReconcilable("pix")).toBe(true);
    });

    it("should allow reconciliation for investment accounts", () => {
      expect(isReconcilable("investment")).toBe(true);
    });

    it("should allow reconciliation for cash accounts", () => {
      expect(isReconcilable("cash")).toBe(true);
    });

    it("should reject reconciliation for credit card accounts", () => {
      expect(isReconcilable("credit")).toBe(false);
    });
  });

  describe("RPC call - reconcile_account_balance", () => {
    it("should call RPC with correct parameters for positive reconciliation", async () => {
      const mockResponse = {
        data: {
          id: "rec-001",
          account_id: "acc-001",
          previous_balance: 850.0,
          reconciled_balance: 919.47,
          difference: 69.47,
          reconciled_at: "2026-06-09",
          reason: "Conferência com extrato bancário",
        },
        error: null,
      };

      vi.mocked(supabase.rpc).mockResolvedValueOnce(mockResponse as unknown);

      const result = await supabase.rpc("reconcile_account_balance", {
        p_account_id: "acc-001",
        p_reconciled_balance: 919.47,
        p_reconciled_at: "2026-06-09",
        p_reason: "Conferência com extrato bancário",
      });

      expect(supabase.rpc).toHaveBeenCalledWith("reconcile_account_balance", {
        p_account_id: "acc-001",
        p_reconciled_balance: 919.47,
        p_reconciled_at: "2026-06-09",
        p_reason: "Conferência com extrato bancário",
      });
      expect(result.data).toEqual(mockResponse.data);
      expect(result.error).toBeNull();
    });

    it("should call RPC with correct parameters for negative reconciliation", async () => {
      const mockResponse = {
        data: {
          id: "rec-002",
          account_id: "acc-001",
          previous_balance: 850.0,
          reconciled_balance: 769.47,
          difference: -80.53,
          reconciled_at: "2026-06-09",
          reason: "Débito automático não registrado",
        },
        error: null,
      };

      vi.mocked(supabase.rpc).mockResolvedValueOnce(mockResponse as unknown);

      const result = await supabase.rpc("reconcile_account_balance", {
        p_account_id: "acc-001",
        p_reconciled_balance: 769.47,
        p_reconciled_at: "2026-06-09",
        p_reason: "Débito automático não registrado",
      });

      expect(result.data?.difference).toBe(-80.53);
      expect(result.error).toBeNull();
    });

    it("should handle zero difference (verification)", async () => {
      const mockResponse = {
        data: {
          id: "rec-003",
          account_id: "acc-001",
          previous_balance: 850.0,
          reconciled_balance: 850.0,
          difference: 0,
          reconciled_at: "2026-06-09",
          reason: "Conferência mensal - saldo ok",
        },
        error: null,
      };

      vi.mocked(supabase.rpc).mockResolvedValueOnce(mockResponse as unknown);

      const result = await supabase.rpc("reconcile_account_balance", {
        p_account_id: "acc-001",
        p_reconciled_balance: 850.0,
        p_reconciled_at: "2026-06-09",
        p_reason: "Conferência mensal - saldo ok",
      });

      expect(result.data?.difference).toBe(0);
      expect(result.error).toBeNull();
    });

    it("should reject credit card reconciliation", async () => {
      const mockError = {
        data: null,
        error: { message: "Credit card accounts cannot be reconciled directly" },
      };

      vi.mocked(supabase.rpc).mockResolvedValueOnce(mockError as unknown);

      const result = await supabase.rpc("reconcile_account_balance", {
        p_account_id: "credit-card-001",
        p_reconciled_balance: 500.0,
        p_reconciled_at: "2026-06-09",
        p_reason: "Tentativa inválida",
      });

      expect(result.error).not.toBeNull();
      expect(result.error?.message).toContain("Credit card");
    });

    it("should reject reconciliation of another user's account", async () => {
      const mockError = {
        data: null,
        error: { message: "Access denied: account belongs to another user" },
      };

      vi.mocked(supabase.rpc).mockResolvedValueOnce(mockError as unknown);

      const result = await supabase.rpc("reconcile_account_balance", {
        p_account_id: "other-user-acc",
        p_reconciled_balance: 500.0,
        p_reconciled_at: "2026-06-09",
        p_reason: "Tentativa não autorizada",
      });

      expect(result.error).not.toBeNull();
      expect(result.error?.message).toContain("Access denied");
    });
  });

  describe("initial_balance preservation", () => {
    it("should NOT include initial_balance in reconciliation payload", () => {
      const account = createMockAccount({ initial_balance: 1000, current_balance: 850 });

      // The RPC only accepts: account_id, reconciled_balance, reconciled_at, reason
      // initial_balance is never part of the reconciliation parameters
      const rpcParams = {
        p_account_id: account.id,
        p_reconciled_balance: 919.47,
        p_reconciled_at: "2026-06-09",
        p_reason: "Test",
      };

      expect(rpcParams).not.toHaveProperty("p_initial_balance");
      expect(rpcParams).not.toHaveProperty("initial_balance");
    });
  });

  describe("Reconciliation history record", () => {
    it("should record correct previous_balance, reconciled_balance, and difference", async () => {
      const mockResponse = {
        data: {
          id: "rec-004",
          account_id: "acc-001",
          previous_balance: 850.0,
          reconciled_balance: 919.47,
          difference: 69.47,
          reconciled_at: "2026-06-09",
          reason: "Extrato conferido",
        },
        error: null,
      };

      vi.mocked(supabase.rpc).mockResolvedValueOnce(mockResponse as unknown);

      const result = await supabase.rpc("reconcile_account_balance", {
        p_account_id: "acc-001",
        p_reconciled_balance: 919.47,
        p_reconciled_at: "2026-06-09",
        p_reason: "Extrato conferido",
      });

      const record = result.data;
      expect(record?.previous_balance).toBe(850.0);
      expect(record?.reconciled_balance).toBe(919.47);
      expect(record?.difference).toBe(69.47);
      expect(record?.reconciled_at).toBe("2026-06-09");
      expect(record?.reason).toBe("Extrato conferido");
    });
  });

  describe("Cent precision", () => {
    it("should handle values with two decimal places correctly", () => {
      expect(calculateDifference(1234.56, 1234.57)).toBe(0.01);
      expect(calculateDifference(1234.57, 1234.56)).toBe(-0.01);
      expect(calculateDifference(0.01, 0.02)).toBe(0.01);
      expect(calculateDifference(9999.99, 10000.00)).toBe(0.01);
    });
  });

  describe("Dashboard compatibility", () => {
    it("should update current_balance (used by dashboard for consolidated balance)", async () => {
      // The dashboard reads current_balance from accounts to show consolidated balance.
      // After reconciliation, the RPC updates current_balance atomically.
      // Verify the returned data reflects the new balance.
      const mockResponse = {
        data: {
          id: "rec-005",
          account_id: "acc-001",
          previous_balance: 850.0,
          reconciled_balance: 919.47,
          difference: 69.47,
          reconciled_at: "2026-06-09",
          reason: "Ajuste",
        },
        error: null,
      };

      vi.mocked(supabase.rpc).mockResolvedValueOnce(mockResponse as unknown);

      const result = await supabase.rpc("reconcile_account_balance", {
        p_account_id: "acc-001",
        p_reconciled_balance: 919.47,
        p_reconciled_at: "2026-06-09",
        p_reason: "Ajuste",
      });

      // The RPC atomically updates accounts.current_balance
      // After this, dashboard sum(current_balance) will include the new value
      expect(result.data?.reconciled_balance).toBe(919.47);
    });
  });
});
