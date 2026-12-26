- Branch separation: staff with profiles.assigned_location_id see only orders/invoices of that branch via RLS (can_access_location); admins and unassigned staff see all. Why: per-store privacy enforced server-side, UI filters are convenience only.
- Order cancellation goes through cancel_order/cancel_invoice RPCs (reason required, stock restored once via orders.stock_reverted); status triggers keep orders and invoices in sync. Why: one audited path, no double restocks.
- POS checkout uses the security-invoker complete_pos_sale RPC; branch stock never falls back to global totals, and a deferred trigger notifies only after receipt items exist. Why: failed checkout cannot leave sales, partial stock deductions or false notifications.
- POS payments: fully paid sales write one pos_sale_payments row per method, credit sales write credit_payments instead, so day totals add both without double counting; day closings are computed and written only by close_pos_day. Why: expected cash cannot be altered from the browser.
- Adding to the POS cart always goes through the quantity/variant window (owner's choice, no one-tap add).
- Luxury Studio templates use a shared Konva renderer for thumbnails and editable exports; text and images remain shared while positions are cached per template/format, so switching cannot lose product details or carry misplaced elements across layouts.

- Luxury poster price overrides are shared presentation text, never catalogue price updates; keep formatting scoped to luxury frames so sales currency remains unchanged.
