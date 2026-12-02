import { describe, expect, it } from "vitest";
import { canRestoreStock, cancellationReasonError, shouldRestoreStock, stockWasDeducted } from "./cancellation";

describe("cancellation stock rules", () => {
  it("treats every POS sale as stock-deducted even before payment approval", () => {
    expect(stockWasDeducted({ channel: "in_store", payment_approved: false })).toBe(true);
  });

  it("does not restore an unapproved online order because no stock was deducted", () => {
    const order = { channel: "online", payment_approved: false, stock_reverted: false };
    expect(stockWasDeducted(order)).toBe(false);
    expect(canRestoreStock(order)).toBe(false);
  });

  it("allows an approved online order to restore stock once", () => {
    expect(canRestoreStock({ channel: "online", payment_approved: true, stock_reverted: false })).toBe(true);
    expect(canRestoreStock({ channel: "online", payment_approved: true, stock_reverted: true })).toBe(false);
  });

  it("never restores stock when staff switch off the return", () => {
    expect(shouldRestoreStock({ channel: "in_store", payment_approved: true, stock_reverted: false }, false)).toBe(false);
  });

  it("requires a concrete cancellation reason", () => {
    expect(cancellationReasonError("   ")).toBe("Enter a cancellation reason (at least 3 characters).");
    expect(cancellationReasonError("Wrong variant")).toBeNull();
  });
});
