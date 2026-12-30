// What a backup holds. Shared by the download in Settings and the weekly copy to Google Drive (drive-backup).
export interface BackupList {
  table: string
  /** Sheet name in Excel, 31 characters at most. */
  title: string
  /** Column that gives a fixed order while reading page by page. */
  key?: string
  /** Database function that answers admins where the table itself hides cost prices. */
  rpc?: string
}

export const BACKUP_GROUPS: { id: string; label: string; lists: BackupList[] }[] = [
  { id: 'sales', label: 'Orders and payments', lists: [
    { table: 'orders', title: 'Orders' },
    { table: 'order_items', title: 'Order items' },
    { table: 'order_item_costs', title: 'Cost of sold items', key: 'order_item_id' },
    { table: 'order_events', title: 'Order history' },
    { table: 'order_returns', title: 'Returns' },
    { table: 'order_return_items', title: 'Returned items' },
    { table: 'pos_sale_payments', title: 'POS payments' },
    { table: 'credit_payments', title: 'Credit payments' },
    { table: 'credit_payments_removed', title: 'Removed credit payments' },
    { table: 'credit_followups', title: 'Credit reminders and dates' },
    { table: 'credit_limits', title: 'Credit limits', key: 'customer_key' },
    { table: 'pos_day_closings', title: 'Day closings' },
    { table: 'whatsapp_order_requests', title: 'WhatsApp orders' },
  ] },
  { id: 'invoices', label: 'Invoices and receipts', lists: [
    { table: 'invoices', title: 'Invoices' },
    { table: 'invoice_items', title: 'Invoice items' },
    { table: 'invoice_payments', title: 'Invoice payments' },
    { table: 'document_links', title: 'Private links of documents' },
    { table: 'invoice_audit_log', title: 'Invoice changes' },
  ] },
  { id: 'egift', label: 'eGift Cards', lists: [
    { table: 'gift_vouchers', title: 'eGift Cards' },
    { table: 'voucher_redemptions', title: 'eGift Card uses' },
  ] },
  { id: 'customers', label: 'Customers and messages', lists: [
    { table: 'profiles', title: 'Customers with an account' },
    { table: 'contacts', title: 'Other customers' },
    { table: 'business_contacts', title: 'Business contacts' },
    { table: 'newsletter_subscribers', title: 'Newsletter' },
    { table: 'contact_submissions', title: 'Messages' },
    { table: 'reviews', title: 'Reviews' },
    { table: 'loyalty_points_log', title: 'Points' },
  ] },
  { id: 'products', label: 'Products and stock', lists: [
    { table: 'categories', title: 'Categories' },
    { table: 'products', title: 'Products', rpc: 'get_admin_products_with_costs' },
    { table: 'product_variants', title: 'Sizes and colours', rpc: 'get_admin_variants_with_costs' },
    { table: 'stock_locations', title: 'Branches' },
    { table: 'product_stock', title: 'Stock per branch' },
    { table: 'variant_stock', title: 'Stock per size and branch' },
    { table: 'stock_movements', title: 'Stock changes' },
    { table: 'stock_transfers', title: 'Stock moves' },
    { table: 'stock_transfer_lines', title: 'Stock move items' },
    { table: 'stock_counts', title: 'Stock counts' },
    { table: 'stock_count_lines', title: 'Stock count items' },
  ] },
  { id: 'suppliers', label: 'Suppliers and their orders', lists: [
    { table: 'suppliers', title: 'Suppliers' },
    { table: 'purchase_orders', title: 'Purchase orders' },
    { table: 'purchase_order_items', title: 'Purchase order items' },
    { table: 'shipments', title: 'Shipments' },
    { table: 'shipment_steps', title: 'Shipment statuses' },
    { table: 'shipment_files', title: 'Shipment papers' },
    { table: 'shipment_costing', title: 'Shipment cost settings', key: 'shipment_id' },
    { table: 'shipment_costs', title: 'Landed costs', key: 'shipment_id,item_id' },
    { table: 'pending_products', title: 'Products before arrival', key: 'product_id' },
  ] },
  { id: 'money', label: 'Expenses and goals', lists: [
    { table: 'expenses', title: 'Expenses' },
    { table: 'expense_bills', title: 'Regular bills' },
    { table: 'expense_budgets', title: 'Budgets', key: 'category' },
    { table: 'sales_goals', title: 'Sales goals', key: 'month' },
  ] },
  { id: 'setup', label: 'Settings, texts and calendar', lists: [
    { table: 'business_settings', title: 'Settings' },
    { table: 'website_content', title: 'Website texts' },
    { table: 'settings_history', title: 'Settings changes' },
    { table: 'calendar_events', title: 'Calendar' },
    { table: 'calendar_tasks', title: 'Calendar tasks' },
  ] },
]

export type BackupRow = Record<string, unknown>
const PAGE = 1000

/** Reads a whole list. The database answers a limited number of rows at a time, so it goes page by page. */
export async function readAll(page: (from: number, to: number) => PromiseLike<{ data: BackupRow[] | null; count: number | null; error: { message: string } | null }>) {
  const rows: BackupRow[] = []
  for (;;) {
    const { data, count, error } = await page(rows.length, rows.length + PAGE - 1)
    if (error) throw new Error(error.message)
    rows.push(...(data ?? []))
    if (!data?.length || rows.length >= (count ?? 0)) {
      if (rows.length < (count ?? 0)) throw new Error("The list stopped before its end")
      return rows
    }
  }
}
