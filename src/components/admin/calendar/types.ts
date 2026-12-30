export type EventType =
  | "reminder" | "task" | "delivery" | "invoice"
  | "marketing" | "staff" | "operations" | "holiday" | "customer";

export type Priority = "low" | "medium" | "high" | "urgent";
export type Recurrence = "daily" | "weekly" | "monthly" | "yearly";

interface Repeats {
  is_recurring: boolean;
  recurrence_rule: Recurrence | null;
  recurrence_interval: number;
  recurrence_end_date: string | null;
}

interface Shared extends Repeats {
  id: string;
  title: string;
  description: string | null;
  priority: Priority;
  assigned_to: string | null;
  created_by: string | null;
  /** Minutes before the time, or before 08:00 without a time. Empty means no reminder. */
  reminder_minutes_before?: number | null;
  /** Missing until the calendar database update has been run. */
  for_team?: boolean;
}

export interface CalendarEvent extends Shared {
  event_type: EventType;
  start_date: string;
  end_date: string | null;
  start_time: string | null;
  end_time: string | null;
  all_day: boolean;
  color: string;
  status: "pending" | "completed" | "cancelled";
  recurrence_days_of_week: number[];
  recurrence_count: number | null;
  linked_entity_type: string | null;
  linked_entity_id: string | null;
  notes: string | null;
  attachments: string[];
  is_system: boolean;
  /** Days of a repeating event that are done, or that were moved or removed. */
  done_dates?: string[];
  skipped_dates?: string[];
}

export interface CalendarTask extends Shared {
  due_date: string | null;
  due_time: string | null;
  status: "todo" | "in_progress" | "completed" | "cancelled";
  category: string;
  completed_at: string | null;
}

export type Kind = "money" | "delivery" | "marketing" | "task" | "team" | "holiday";

export const KINDS: { value: Kind; label: string; short: string; ink: string; fill: string; type: EventType }[] = [
  { value: "task", label: "Tasks", short: "Task", ink: "#1f5a78", fill: "#deeef5", type: "task" },
  { value: "marketing", label: "Marketing", short: "Marketing", ink: "#8a2c63", fill: "#f8e3ef", type: "marketing" },
  { value: "delivery", label: "Deliveries", short: "Delivery", ink: "#7d5300", fill: "#fbeed0", type: "delivery" },
  { value: "money", label: "Money and tax", short: "Money", ink: "#a02f14", fill: "#fbe5de", type: "invoice" },
  { value: "team", label: "Team", short: "Team", ink: "#23713a", fill: "#e3f1e5", type: "staff" },
  { value: "holiday", label: "Holidays", short: "Holiday", ink: "#4d3d32", fill: "#ebe5de", type: "holiday" },
];

export const kindOf = (type: EventType): Kind => KINDS.find((k) => k.type === type)?.value ?? "task";
export const kindInfo = (kind: Kind) => KINDS.find((k) => k.value === kind)!;

export const PRIORITIES: { value: Priority; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Normal" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];

/** What an entry can be linked to by hand, and where that leads. */
export const LINKS: Record<string, { label: string; to: string }> = {
  invoice: { label: "Invoice", to: "/admin/invoices" },
  purchase_order: { label: "Purchase order", to: "/admin/stock?tab=deliveries&list=orders" },
  product: { label: "Product", to: "/admin/stock?view=low-stock" },
  customer: { label: "Customer", to: "/admin/customers" },
};

/** Where an entry made by the shop system leads to. */
export const shopLink = (e: Pick<CalendarEvent, "linked_entity_type" | "linked_entity_id">) =>
  e.linked_entity_type === "studio_post"
    ? { label: "Post", open: "Open the post", to: `/admin/creative-studio?post=${e.linked_entity_id}` }
    : e.linked_entity_type === "expense_bill" ? { label: "Regular bill", open: "Open Expenses", to: "/admin/expenses" }
    : e.linked_entity_type === "credit_sale" ? { label: "Credit sale", open: "Open Credit", to: "/admin/credit" }
    : LINKS[e.linked_entity_type ?? ""] && {
        ...LINKS[e.linked_entity_type!],
        open: `Open ${LINKS[e.linked_entity_type!].label.toLowerCase()}s`,
      };
