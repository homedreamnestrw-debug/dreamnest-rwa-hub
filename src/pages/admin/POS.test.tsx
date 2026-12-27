import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import POS from "./POS";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), writes: vi.fn(), stock: 3, request: null as Record<string, unknown> | null }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "seller", email: "test@example.invalid" }, isBranchLocked: false, assignedLocationId: null }),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => true }));
vi.mock("@/components/admin/orders/OrderSourcePicker", () => ({ OrderSourceDialog: () => null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: mocks.rpc,
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const result = () => ({ data: table === "products" ? [{ id: "product", name: "Test towel", price: 1000, stock_quantity: 99, variant_attributes: {} }]
        : table === "stock_locations" ? [{ id: "home", name: "Home Store", created_at: "2026-04-21" }, { id: "main", name: "Main Showroom", created_at: "2026-04-08" }]
        : table === "product_stock" ? (filters.location_id === "main" ? [{ product_id: "product", quantity: mocks.stock }] : [])
        : table === "profiles" ? { full_name: "Test seller" } : [], error: null });
      const query = {
        select: () => query,
        eq: (key: string, value: unknown) => { filters[key] = value; return query; },
        in: () => query,
        limit: () => query,
        order: () => query,
        single: () => Promise.resolve(result()),
        maybeSingle: () => Promise.resolve({ data: table === "pos_discount_requests" ? mocks.request : null, error: null }),
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve),
        insert: mocks.writes,
        delete: mocks.writes,
      };
      return query;
    },
  },
}));

let queryClient: QueryClient;
beforeEach(() => {
  sessionStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  mocks.stock = 3;
  mocks.request = null;
  mocks.writes.mockReset();
  mocks.rpc.mockReset().mockImplementation(async (name: string) => {
    if (name === "complete_pos_sale") {
      mocks.stock -= 1;
      return { data: [{ id: "order", order_number: 203, receipt_id: "receipt" }], error: null };
    }
    return { data: [{ business_name: "DreamNest", vat_percentage: 18 }], error: null };
  });
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => { cleanup(); queryClient.clear(); });

async function addTowel() {
  render(<QueryClientProvider client={queryClient}><POS /></QueryClientProvider>);
  const product = await screen.findByRole("button", { name: /Test towel/ });
  await waitFor(() => expect(product).toBeEnabled());
  fireEvent.click(product);
  await screen.findByLabelText("Quantity");
  fireEvent.click(screen.getByRole("button", { name: "Add to Sale" }));
  fireEvent.click(await screen.findByRole("button", { name: /Checkout/ }));
  return screen.findByRole("button", { name: /Complete Sale/ });
}

describe("POS checkout interaction", () => {
  it("submits one atomic sale at the primary branch and refreshes its stock", async () => {
    fireEvent.click(await addTowel());
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("complete_pos_sale", expect.objectContaining({
      p_order: expect.objectContaining({ location_id: "main", subtotal: 1000, total: 1000 }),
      p_items: [expect.objectContaining({ product_id: "product", quantity: 1, unit_price: 1000 })],
      p_tax_rate: 18,
    })));
    await waitFor(() => expect(queryClient.getQueryData<{ stock_quantity: number }[]>(["pos-products", "main"])?.[0]?.stock_quantity).toBe(2));
    expect(mocks.rpc.mock.calls.filter(([name]) => name === "complete_pos_sale")).toHaveLength(1);
    expect(mocks.writes).not.toHaveBeenCalled();
  });

  it("keeps the sale available to retry after a stock failure without separate deletions", async () => {
    mocks.rpc.mockImplementation(async (name: string) => name === "complete_pos_sale"
      ? { data: null, error: { message: "Insufficient stock" } }
      : { data: [{ business_name: "DreamNest", vat_percentage: 18 }], error: null });
    fireEvent.click(await addTowel());
    await waitFor(() => expect(mocks.rpc.mock.calls.filter(([name]) => name === "complete_pos_sale")).toHaveLength(1));
    const retry = await screen.findByRole("button", { name: /Complete Sale/ });
    await waitFor(() => expect(retry).toBeEnabled());
    fireEvent.click(retry);
    await waitFor(() => expect(mocks.rpc.mock.calls.filter(([name]) => name === "complete_pos_sale")).toHaveLength(2));
    expect(mocks.writes).not.toHaveBeenCalled();
  });

  it("stops a discount above the seller's limit until an admin approves it", async () => {
    mocks.rpc.mockImplementation(async (name: string) => ({
      data: name === "my_discount_limit" ? 10 : name === "request_pos_discount" ? "request"
        : name === "complete_pos_sale" ? [{ id: "order", order_number: 203 }] : [{ business_name: "DreamNest", vat_percentage: 18 }],
      error: null,
    }));
    const complete = await addTowel();
    const setPrice = (value: string) => {
      fireEvent.click(screen.getByRole("button", { name: /each/ }));
      const field = screen.getByLabelText("Unit price of Test towel");
      fireEvent.change(field, { target: { value } });
      fireEvent.blur(field);
    };
    setPrice("900");
    expect(complete).toBeEnabled();
    setPrice("700");
    expect(screen.getByText(/30% below the normal price. You can give up to 10%/)).toBeInTheDocument();
    expect(complete).toBeDisabled();

    mocks.request = { id: "request", location_id: "main", net_total: 700, status: "approved", decided_name: "Boss", items: [{ product_id: "product", variant_id: null, quantity: 1 }] };
    fireEvent.click(screen.getByRole("button", { name: "Ask an admin" }));
    await screen.findByText(/Boss approved this discount/);
    expect(mocks.rpc).toHaveBeenCalledWith("request_pos_discount", expect.objectContaining({ p_location: "main", p_net: 700 }));
    expect(complete).toBeEnabled();
    setPrice("600"); // lower than what was approved
    expect(complete).toBeDisabled();
  });
});