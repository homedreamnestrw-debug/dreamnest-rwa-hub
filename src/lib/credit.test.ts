import { describe, expect, it } from "vitest";
import { debtors, listed, payments, receiptMessage, reminderMessage, salesToMove, spread, summary, type CreditPayment, type CreditSale } from "./credit";

const now = new Date(2026, 11, 28, 12);
const at = (daysAgo: number) => new Date(2026, 11, 28 - daysAgo, 10).toISOString();
const sale = (id: string, o: Partial<CreditSale> = {}): CreditSale => ({
  id, order_number: Number(id), created_at: at(5), channel: "in_store", status: "pending", payment_status: "unpaid", payment_approved: true,
  total: 100, location_id: "main", customer_id: null, guest_name: null, guest_phone: null, guest_email: null, served_by: null,
  credit_payments: [], order_items: [], ...o,
} as CreditSale);
const paid = (order_id: string, amount: number, o: Partial<CreditPayment> = {}): CreditPayment => ({
  id: `${order_id}-${amount}`, order_id, amount, payment_method: "cash", note: null, received_by: null, created_at: at(1), ...o,
});

const sales = [
  sale("1", { guest_name: "Customer B", guest_phone: "0780000002", created_at: at(70), payment_status: "partial", credit_payments: [paid("1", 40, { batch_id: "x" })] }),
  sale("2", { guest_name: "Customer B", guest_phone: "+250 780 000 002" }),
  sale("3", { customer_id: "u1", created_at: at(40) }),
  sale("4", { guest_name: "Online shopper", channel: "online", payment_approved: false }),
  sale("5", { guest_name: "Refunded", payment_status: "refunded", credit_payments: [paid("5", 20)] }),
  sale("6", { guest_name: "Customer C", payment_status: "paid", credit_payments: [paid("6", 100, { created_at: at(40) })] }),
];
const accounts = [{ user_id: "u1", full_name: "Customer A", phone: "0780000001" }];
const all = debtors(sales, accounts, now);

describe("customer credit", () => {
  it("counts neither refunded sales nor online orders nobody paid for", () => {
    expect(all.map((d) => [d.name, d.owed]).sort()).toEqual([["Customer A", 100], ["Customer B", 160], ["Customer C", 0]]);
    expect(summary(all, now)).toMatchObject({ owed: 260, openSales: 3, customers: 2, late: 160, lateCustomers: 2, soon: 0, received: 40, receivedCount: 1 });
    expect(summary(all, now).ages.map((a) => a.amount)).toEqual([100, 100, 60, 0]); // 5, 40 and 70 days old, with 30 days to pay
  });

  it("puts a phone number typed in two ways on one customer, also with an account", () => {
    const same = debtors([...sales, sale("7", { guest_name: "A. at the shop", guest_phone: "780000001" })], accounts, now).find((d) => d.name === "Customer A");
    expect(same?.open.map((s) => s.id)).toEqual(["3", "7"]);
  });

  it("finds customers and shows the oldest debt first", () => {
    expect(listed(all, "owing", "").map((d) => d.name)).toEqual(["Customer B", "Customer A"]);
    expect(listed(all, "owing", "0780 000 001").map((d) => d.name)).toEqual(["Customer A"]);
    expect(listed(all, "owing", "#2").map((d) => d.name)).toEqual(["Customer B"]);
    expect(listed(all, "paid", "").map((d) => d.name)).toEqual(["Customer C"]);
  });

  it("pays the oldest sale first and shows a spread payment as one", () => {
    const b = all.find((d) => d.name === "Customer B")!;
    expect(spread(b.open, 90).map((l) => [l.sale.id, l.paid, l.left])).toEqual([["1", 60, 0], ["2", 30, 70]]);
    const both = [sales[0], sale("2", { credit_payments: [paid("2", 10, { batch_id: "x" })] })];
    expect(payments(both)).toMatchObject([{ amount: 50, orders: ["1", "2"] }]);
  });

  it("follows the agreed day instead of the usual 30 days", () => {
    const [d] = debtors([sale("8", { guest_name: "D", created_at: at(70), credit_due: "2027-01-02" })], [], now);
    expect([d.due, d.late]).toEqual(["2027-01-02", -5]);
    expect(listed([d], "soon", "")).toHaveLength(1);
    expect(listed([d], "late", "")).toHaveLength(0);
    expect(reminderMessage(d, { ussd: "*182#", name: "SHOP" })).toMatch(/sale #8\. It is due on 2 January\.[\s\S]*dial \*182#/);
    const b = all.find((x) => x.name === "Customer B")!;
    expect(reminderMessage(b)).toMatch(/160 is still open for sales #1 and #2\. .*60 of it was due on/);
    expect(salesToMove(b, "2027-01-04")).toEqual(["1"]);
    expect(salesToMove(b, "2026-10-01")).toEqual(["1", "2"]);
  });

  it("writes the receipt", () => {
    expect(receiptMessage("Customer B", 90, "mtn_momo", 70)).toContain("MTN MoMo");
    expect(receiptMessage("Customer B", 160, "cash", 0)).toContain("Everything is paid");
  });
});
