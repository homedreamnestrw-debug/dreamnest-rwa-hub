import { describe, expect, it } from "vitest";
import { emailHtml, messageStage, orderMessage } from "./orderMessages";
import { orderNews } from "./orderNews";
import type { ShopOrder } from "./orders";

const order = (o: Partial<ShopOrder>) => ({
  id: "o", order_number: 1064, channel: "online", status: "shipped", payment_status: "unpaid", payment_approved: true, payment_method: "cash", delivery_method: "ship",
  total: 105000, guest_name: "Customer C", guest_phone: null, credit_payments: [],
  order_items: [{ quantity: 1, products: { name: "Tencel Set" }, product_variants: { variant_name: "Queen, Sage" } }], ...o,
}) as unknown as ShopOrder;
const shop = { address: "Street 1, Kigali" };

describe("messages about an order", () => {
  it("says who brings it, when, and what to pay", () => {
    expect(orderMessage(order({ delivery_by: "Moto driver, 078 000 0020", delivery_expected: "Today, before 17:00" }), "sent", shop)).toBe(
      "Hello Customer C, your DreamNest order #1064 is on its way.\n\n1 × Tencel Set, Queen, Sage\nTotal: Rwf 105,000\n\n"
      + "Expected: Today, before 17:00\nBrought by: Moto driver, 078 000 0020\nYou pay Rwf 105,000 when it arrives.\n\nThank you for choosing DreamNest.");
  });

  it("asks for no money when it is paid, and leaves out what is not known", () => {
    const paid = order({ payment_status: "paid", payment_method: "mtn_momo", guest_name: null });
    expect(orderMessage(paid, "sent", shop)).toBe("Hello, your DreamNest order #1064 is on its way.\n\n1 × Tencel Set, Queen, Sage\nTotal: Rwf 105,000\n\nThank you for choosing DreamNest.");
    expect(orderMessage(paid, "confirmed", shop)).toContain("Your payment is received.");
    expect(orderMessage(order({ delivery_method: "pickup" }), "ready", shop)).toContain("Our shop: Street 1, Kigali\nYou pay Rwf 105,000 when you pick it up.");
  });

  it("follows the step of the order", () => {
    expect([{ status: "pending", payment_approved: false }, { status: "processing" }, {}, { status: "delivered" }, { status: "cancelled" }].map((o) => messageStage(order(o as Partial<ShopOrder>))))
      .toEqual(["received", "confirmed", "sent", "delivered", "cancelled"]);
  });

  it("keeps typed text as text in the email", () => {
    expect(emailHtml("Hello <b>\n\nA\nB", false)).toContain("<p>Hello &lt;b&gt;</p><p>A<br>B</p>");
  });

  it("tells the customer the news in the account", () => {
    expect([order({}), order({ status: "processing", payment_status: "paid" }), order({ payment_approved: false, status: "pending", payment_method: "mtn_momo" }), order({ status: "delivered" })].map(orderNews))
      .toEqual(["On its way to you. You pay when it arrives.", "Confirmed. We are preparing it.", "We are checking your payment.", "Delivered. Not fully paid yet."]);
  });
});
