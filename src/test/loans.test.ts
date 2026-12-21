import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({
  supabase: {},
}));

import { calculatePRICE } from "@/lib/loans";

describe("calculatePRICE", () => {
  it("distributes a zero-interest principal across installments with cent precision", () => {
    expect(calculatePRICE(1000, 0, 3)).toEqual([333.33, 333.33, 333.34]);
  });

  it("keeps interest in the total and settles the remaining balance in the final installment", () => {
    const installments = calculatePRICE(1200, 0.01, 12);

    expect(installments).toHaveLength(12);
    expect(installments.slice(0, 11)).toEqual(Array(11).fill(106.62));
    expect(installments[11]).toBe(106.6);
    expect(installments.reduce((total, value) => total + value, 0)).toBeCloseTo(1279.42, 2);
    expect(installments.reduce((total, value) => total + value, 0)).toBeGreaterThan(1200);
  });

  it("returns zero-value installments for a zero principal", () => {
    expect(calculatePRICE(0, 0.02, 4)).toEqual([0, 0, 0, 0]);
  });

  it("rejects invalid financial inputs instead of producing NaN or Infinity", () => {
    expect(calculatePRICE(1000, 0.01, 0)).toEqual([]);
    expect(calculatePRICE(1000, -0.01, 12)).toEqual([]);
    expect(calculatePRICE(-1000, 0.01, 12)).toEqual([]);
    expect(calculatePRICE(1000, 0.01, 2.5)).toEqual([]);
  });
});
