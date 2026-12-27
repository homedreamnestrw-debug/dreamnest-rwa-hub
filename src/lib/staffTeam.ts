import { supabase } from "@/integrations/supabase/client";
import { SEO_SITE_URL } from "@/lib/seo";

export type StaffRole = "admin" | "staff" | "stock_manager";
/** signed_up: has an account now, but the email was never proven, so an admin lets them in. */
export type StaffState = "active" | "paused" | "invited" | "signed_up";

export interface TeamMember {
  user_id: string | null;
  email: string;
  full_name: string | null;
  phone: string | null;
  roles: StaffRole[];
  location_id: string | null;
  last_seen: string | null;
  state: StaffState;
  since: string;
}

export interface StaffChange {
  id: string; person: string; action: string; detail: string | null; changed_by: string | null; created_at: string;
}

export type JobKey = "sales" | "stock" | "both" | "admin";

const SALES_CAN = ["Sell at the POS and handle orders", "See customers, messages and reviews", "Count and move stock"];
const STOCK_CAN = ["Change products, prices and costs", "Count and move stock", "Work with suppliers and purchase orders"];
const MONEY = "Approve payments or eGift Cards";
const REPORTS = "See expenses, Analytics or this page";

export const JOBS: Record<JobKey, { label: string; roles: StaffRole[]; summary: string; can: string[]; cannot: string[] }> = {
  sales: {
    label: "Sales", roles: ["staff"], summary: "Sells and handles orders, customers and messages.",
    can: SALES_CAN, cannot: [MONEY, "Delete orders or change product prices", REPORTS],
  },
  stock: {
    label: "Stock manager", roles: ["stock_manager"], summary: "Products, stock, suppliers and purchase orders. No selling.",
    can: STOCK_CAN, cannot: ["Sell, or see orders and customers", MONEY, REPORTS],
  },
  both: {
    label: "Sales and stock", roles: ["staff", "stock_manager"], summary: "Both of the above.",
    can: [...SALES_CAN.slice(0, 2), ...STOCK_CAN], cannot: [MONEY, "Delete orders", REPORTS],
  },
  admin: {
    label: "Admin", roles: ["admin"], summary: "Everything, including money and the team.",
    can: ["Everything, in all branches", "Approve payments and see all money", "Add and remove people"], cannot: [],
  },
};
export const JOB_KEYS = Object.keys(JOBS) as JobKey[];

export function jobOf(roles: StaffRole[]): JobKey {
  if (roles.includes("admin")) return "admin";
  if (roles.includes("stock_manager")) return roles.includes("staff") ? "both" : "stock";
  return "sales";
}

export const memberName = (m: TeamMember) => m.full_name?.trim() || m.email;

export function initials(name: string): string {
  const words = name.split("@")[0].split(/[\s._-]+/).filter(Boolean);
  return ((words[0]?.[0] ?? "?") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}

const STATE_ORDER: Record<StaffState, number> = { signed_up: 0, active: 1, invited: 2, paused: 3 };

/** People who need the admin first, then yourself, admins, everyone else by name. */
export function sortTeam(team: TeamMember[], me?: string): TeamMember[] {
  const rank = (m: TeamMember) => STATE_ORDER[m.state] * 10 + (m.user_id && m.user_id === me ? 0 : m.roles.includes("admin") ? 1 : 2);
  return [...team].sort((a, b) => rank(a) - rank(b) || memberName(a).localeCompare(memberName(b)));
}

export function inviteMessage(email: string): string {
  return `You are invited to the DreamNest team. Create your account with this email address: ${email}\n${SEO_SITE_URL}/auth/signup\nThen open the confirmation email and sign in.`;
}

// The generated database types do not know these functions yet.
const call = async <T,>(name: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (supabase.rpc as any)(name, args);
  if (error) {
    // PGRST202: the function does not exist
    throw new Error(error.code === "PGRST202"
      ? "The team page needs its database update first. Run it in the Supabase SQL Editor, then reload this page."
      : error.message);
  }
  return data as T;
};

export const loadTeam = () => call<TeamMember[]>("staff_team");
export const addMember = (email: string, roles: StaffRole[], location: string | null) =>
  call<"added" | "invited">("staff_add", { p_email: email, p_roles: roles, p_location: location });
export const cancelInvite = (email: string) => call<null>("staff_cancel_invite", { p_email: email });
export const updateMember = (user: string, roles: StaffRole[], location: string | null, name: string, phone: string) =>
  call<null>("staff_update", { p_user: user, p_roles: roles, p_location: location, p_name: name, p_phone: phone });
export const setPaused = (user: string, paused: boolean) => call<null>("staff_set_paused", { p_user: user, p_paused: paused });
export const removeMember = (user: string) => call<null>("staff_remove", { p_user: user });

export async function loadStaffHistory(): Promise<StaffChange[]> {
  const { data, error } = await (supabase.from as any)("staff_access_log").select("*").order("created_at", { ascending: false }).limit(100);
  if (error) throw error;
  return data;
}
