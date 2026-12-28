import { expect, it } from "vitest";
import type { Debtor } from "@/lib/credit";
import { statementRows } from "./statementPdf";

it("ends a statement at what is still open", () => {
  const pay = { note: null, received_by: null, payment_method: "cash", batch_id: "x" };
  const sale = { channel: "in_store", status: "pending", payment_status: "partial", order_items: [] };
  const sales = [
    { ...sale, id: "a", order_number: 1, total: 100, created_at: "2026-11-01", payment_status: "paid", credit_payments: [{ ...pay, id: "p", order_id: "a", amount: 60, created_at: "2026-12-01" }] },
    { ...sale, id: "b", order_number: 2, total: 80, created_at: "2026-11-05", credit_payments: [{ ...pay, id: "q", order_id: "b", amount: 30, created_at: "2026-12-01" }] },
  ];
  const rows = statementRows({ sales } as unknown as Debtor);
  // Sale #1 is marked paid with 40 settled outside the payment lines.
  expect(rows.map((r) => [r.amount, r.balance])).toEqual([[100, 100], [-40, 60], [80, 140], [-90, 50]]);
});
