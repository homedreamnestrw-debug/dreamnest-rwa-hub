import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Debtor } from "@/lib/credit";
import { CreditPaymentDialog } from "./CreditPaymentDialog";

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
beforeEach(() => { mocks.rpc.mockReset(); });
afterEach(cleanup);

const debtor = (...branches: string[]) => {
  const open = branches.map((location_id, i) => ({ id: String(i), order_number: i, location_id, total: 500, status: "pending", payment_status: "unpaid", credit_payments: [] }));
  return { key: "k", name: "Customer", phone: null, open, sales: open, owed: open.length * 500 } as unknown as Debtor;
};
const fill = (method: string) => {
  fireEvent.change(screen.getByLabelText(/How much/), { target: { value: "300" } });
  fireEvent.click(screen.getByRole("button", { name: method }));
};

it("sends only the same payment again when the answer got lost", async () => {
  mocks.rpc.mockResolvedValueOnce({ error: { message: "TypeError: Failed to fetch", code: "" } }).mockResolvedValue({ error: null });
  render(<CreditPaymentDialog debtor={debtor("a")} onClose={() => {}} onSaved={() => {}} />);
  fill("MTN MoMo");
  fireEvent.click(screen.getByRole("button", { name: "Save payment" }));
  const again = await screen.findByRole("button", { name: "Try again" });
  expect(screen.getByLabelText(/How much/)).toBeDisabled();
  fireEvent.click(again);
  await screen.findByText("Payment saved");
  expect(mocks.rpc.mock.calls[1]).toEqual(mocks.rpc.mock.calls[0]);
});

it("reloads the amounts when closed without an answer", async () => {
  mocks.rpc.mockResolvedValue({ error: { message: "TypeError: Failed to fetch", code: "" } });
  const onSaved = vi.fn(), onClose = vi.fn();
  render(<CreditPaymentDialog debtor={debtor("a")} onClose={onClose} onSaved={onSaved} />);
  fill("Card");
  fireEvent.click(screen.getByRole("button", { name: "Save payment" }));
  await screen.findByRole("button", { name: "Try again" });
  fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
  expect(onSaved).toHaveBeenCalledOnce();
  expect(onClose).toHaveBeenCalledOnce();
});

it("can be corrected after the database refused it", async () => {
  mocks.rpc.mockResolvedValue({ error: { message: "Too much", code: "P0001" } });
  render(<CreditPaymentDialog debtor={debtor("a")} onClose={() => {}} onSaved={() => {}} />);
  fill("Cash");
  fireEvent.click(screen.getByRole("button", { name: "Save payment" }));
  await screen.findByText("Not saved. Too much");
  await waitFor(() => expect(screen.getByLabelText(/How much/)).toBeEnabled());
});

it("keeps cash within one branch", () => {
  render(<CreditPaymentDialog debtor={debtor("a", "b")} onClose={() => {}} onSaved={() => {}} />);
  fill("Cash");
  expect(screen.getByRole("button", { name: "Save payment" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Card" }));
  expect(screen.getByRole("button", { name: "Save payment" })).toBeEnabled();
});
