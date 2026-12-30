import { supabase } from "@/integrations/supabase/client";
import type { TeamUpdate } from "../../supabase/functions/_shared/teamEmail";

export * from "../../supabase/functions/_shared/teamEmail";

/** `needs`: the table and column its database update adds. Without it the team cannot see the feature yet. */
export type LibraryUpdate = TeamUpdate & { needs?: [table: string, column: string] };

const MY_POSTS: [string, string] = ["creative_assets", "status"];
const SAFE_ACCESS: [string, string] = ["staff_access_log", "id"];

/**
 * What changed in the admin, ready to email. Add new features here once they are live.
 * Keep each id forever: it is how the page knows what was already sent.
 */
export const UPDATE_LIBRARY: LibraryUpdate[] = [
  // Home
  { id: "home-page", area: "home", jobs: ["sales", "stock"], title: "A start page for your day",
    what: "After signing in, the team starts on Home: what to do today, products running low and, if you sell, orders to send and how many sales you made today. It shows no sales totals. Admins still start on their own pages.",
    helps: "You see what needs you first, without opening each page." },
  { id: "home-days-off", area: "home", jobs: ["sales", "stock"], needs: ["staff_days_off", "id"], title: "Ask for days off in the app",
    what: "Ask on the Home page, and an admin approves or refuses. Approved days show on the Calendar for the team. Only you and the admins can read the reason.",
    helps: "You get a clear answer, and everyone knows who is away." },

  { id: "home-quick-bar", area: "home", jobs: ["sales"], title: "Shortcuts to the pages you use most",
    what: "The top of the admin now has shortcuts to Products and Orders, with Expenses for admins, and on a computer also POS, Calendar and Studio. On a phone, a bar at the bottom of the admin opens your start page, POS, Calendar, Studio and the full menu. It steps aside during POS checkout, so the payment buttons keep the full screen.",
    helps: "The pages you use most are one tap away." },

  // POS
  { id: "pos-checkout", area: "pos", jobs: ["sales"], title: "The total and payment stay in view",
    what: "The total and the payment buttons no longer scroll away. On a phone, checkout opens on its own screen. A sale you started is still there after a refresh.",
    helps: "Less scrolling with a customer in front of you, and nothing to enter twice." },
  { id: "pos-find", area: "pos", jobs: ["sales"], title: "Find products faster",
    what: "Tap a category or Best sellers to shorten the list, or type or scan a SKU and press Enter. Products and the cart can also show as small rows in two columns.",
    helps: "You reach the right product in fewer taps and see more on one screen." },
  { id: "pos-change", area: "pos", jobs: ["sales"], title: "The POS works out the change",
    what: "Type the cash the customer gives you and the POS shows the change to give back.",
    helps: "No calculator, and fewer mistakes with cash." },
  { id: "pos-split", area: "pos", jobs: ["sales"], needs: ["pos_sale_payments", "id"], title: "One sale, several payments",
    what: "A customer can pay part in cash and part by MoMo, Airtel Money or card, with a reference if you want one.",
    helps: "Each amount is saved under the right method, so the day adds up." },
  { id: "pos-hold", area: "pos", jobs: ["sales"], needs: ["pos_held_sales", "id"], title: "Put a sale on hold",
    what: "Hold a sale while a customer decides, serve the next person, then open it again. Your branch shares the sales on hold. Holding a sale does not reserve the stock.",
    helps: "The queue keeps moving and you don't start again." },
  { id: "pos-day", area: "pos", jobs: ["sales"], needs: ["pos_day_closings", "id"], title: "Today's sales and closing the day",
    what: "See today's sales and print a receipt again. At the end of the day, count the cash and the POS compares it with what should be there.",
    helps: "A difference shows the same day, while everyone still remembers what happened." },
  { id: "pos-discount", area: "pos", jobs: ["sales"], needs: ["pos_discount_requests", "id"], title: "Ask for a bigger discount in the POS",
    what: "If a discount is above your limit, press Ask an admin and give the reason. An admin approves or refuses it in Payment Approvals.",
    helps: "You get a clear answer in the POS, without phone calls." },
  { id: "pos-repayments", area: "pos", jobs: ["sales"], needs: ["pos_credit_requests", "id"], title: "Take repayments in the POS",
    what: "Press Repayment, choose the customer and enter what they pay. The oldest sale is paid first, and you can send the receipt on WhatsApp. Cash is counted when you close the day.",
    helps: "A customer can pay off their credit with whoever is at the counter." },
  { id: "pos-credit", area: "pos", jobs: ["sales"], needs: ["pos_credit_requests", "id"], title: "See what a customer owes before you sell on credit",
    what: "For a sale on credit you choose the day to pay the rest, and the POS shows what the customer already owes. If they are late or would go over their limit, take a payment first or press Ask an admin.",
    helps: "You know at once if you can sell on credit, and the answer comes in the POS." },
  { id: "pos-egift", area: "pos", jobs: ["sales"], needs: ["gift_vouchers", "sold_location_id"], title: "Sell and check eGift Cards in the POS",
    what: "Press eGift Card to sell one at the counter: take the money, and an admin sends the code to the customer. You can print the card without the code. Only the customer and admins see codes, so ask the customer for the code when they pay with a card. The same window shows what is left on a card and until when it works. Cash is counted when you close the day.",
    helps: "The code stays private, and you can always tell a customer what their card is worth." },

  // Stock Hub
  { id: "stock-list", area: "stock", jobs: ["sales", "stock"], needs: ["stock_movements", "cause"], title: "A clearer stock list",
    what: "Every size and colour shows its stock in each branch, what sold in 30 days and how long the rest will last.",
    helps: "You can tell a customer at once what we have and where it is." },
  { id: "stock-change", area: "stock", jobs: ["sales", "stock"], needs: ["stock_movements", "cause"], title: "Every stock change has a reason and a name",
    what: "Change stock by the number of pieces and choose why. The History tab shows who changed what and when, and nobody can edit it.",
    helps: "When a number looks wrong, you find the cause instead of guessing." },
  { id: "stock-counts", area: "stock", jobs: ["sales", "stock"], needs: ["stock_counts", "id"], title: "Count the shelves on your phone",
    what: "In the Counts tab, choose a category or a whole branch and type what you see. Every number is saved at once, so you can pause, or share a count with a colleague. One button corrects the differences.",
    helps: "No paper lists, and you can count while the shop is open." },
  { id: "stock-moves", area: "stock", jobs: ["sales", "stock"], needs: ["stock_transfers", "id"], title: "Moves between branches are confirmed on arrival",
    what: "Send several products in one move. They leave one branch at once and reach the other when someone there confirms them. Missing pieces go back or are written off.",
    helps: "Nothing gets lost on the way without anyone noticing." },
  { id: "stock-order", area: "stock", jobs: ["stock"], needs: ["purchase_order_items", "received_quantity"], title: "The app suggests what to order",
    what: "The To order tab proposes how many of each size and colour to buy, from the last 30 days of sales, what is in stock and what is on the way. One button makes the order for a supplier.",
    helps: "You order in time, and don't buy too much of what sells slowly." },
  { id: "stock-deliveries", area: "stock", jobs: ["stock"], needs: ["purchase_order_items", "received_quantity"], title: "Deliveries go straight into stock",
    what: "The Deliveries tab replaces Purchase Orders. Enter what arrived and the pieces are added to the stock of the branch you choose. If some are missing, the order stays open for the rest.",
    helps: "You enter a delivery once. The same delivery cannot be added twice." },
  { id: "stock-shipments", area: "stock", jobs: ["stock"], needs: ["shipments", "id"], title: "Follow a shipment from the supplier to the shop",
    what: "The Shipments tab replaces Deliveries. Put supplier orders in a shipment, mark each status from ordered to cleared, and keep photos and papers with it. Orders can be in USD or RMB. Admins also record payments and expenses there.",
    helps: "Everyone sees where the goods are, and nothing about an order gets lost in chats." },
  { id: "stock-landed", area: "stock", jobs: [], needs: ["shipment_costs", "item_id"], title: "What each piece really cost, and its new price",
    what: "Cost and price in a shipment shares transport by volume and clearing by value, and adds duty and import VAT for each tax group. Set a margin to get a price. A price that would go down waits for your decision.",
    helps: "Prices cover everything you paid, and the profit of past sales stays as it was." },
  { id: "stock-new-products", area: "stock", jobs: ["stock"], needs: ["pending_products", "product_id"], title: "New products ready before they arrive",
    what: "Open a shipment and press Upload a list. An Excel file, PDF, photo or WeChat text becomes a supplier order, Chinese included. New products stay hidden while you add photos, all at once if you like, and go in the shop when the shipment is approved. Add by hand is for products without a list.",
    helps: "On the day the goods arrive there is nothing left to type." },
  { id: "stock-import", area: "stock", jobs: ["stock"], needs: ["stock_movements", "cause"], title: "Safer imports",
    what: "Empty cells in an import file keep what the product already has. A file you exported can be imported again without making double products.",
    helps: "You can correct many products at once without damaging the others." },
  { id: "stock-approve", area: "stock", jobs: [], needs: ["stock_movements", "cause"], title: "Online orders take stock from the right branch",
    what: "Approving a payment takes the whole order from one branch that has everything. A payment can be approved only once, and cancelling a paid order can put its stock back.",
    helps: "Stock is never taken off twice for one order." },

  // Calendar
  { id: "calendar-one", area: "calendar", jobs: ["sales", "stock"], title: "Tasks and events in one calendar",
    what: "Tasks, deliveries, marketing and holidays are together, by month, by week or as a list. Late work is listed beside the calendar, and you tick things off when they are done.",
    helps: "One place shows what is due today and what is late." },
  { id: "calendar-reminders", area: "calendar", jobs: ["sales", "stock"], needs: ["calendar_events", "for_team"], title: "Reminders for everything that repeats",
    what: "A weekly or monthly entry now reminds you every time, not only the first time. Entries for the whole team are visible to everyone.",
    helps: "Regular work is not forgotten." },

  // Creative Studio
  { id: "studio-price", area: "studio", jobs: ["sales"], title: "The right price and badge on every post",
    what: "The poster and the caption use the same price as the website. Choose New arrival, Back in stock or Sale once and both change. French and Kinyarwanda work on the poster too.",
    helps: "Customers see the same price everywhere, and you have less to check." },
  { id: "studio-share", area: "studio", jobs: ["sales"], title: "Share from your phone",
    what: "The Studio now fits a phone. Share picture opens WhatsApp, Instagram and your other apps, and copies the caption for you to paste. You can also make all 4 sizes at once.",
    helps: "A post is ready in a few taps, without a computer." },
  { id: "studio-posts", area: "studio", jobs: ["sales"], needs: MY_POSTS, title: "My posts keeps your work",
    what: "Save a poster and open it again later, plan it for a day with a reminder, and see which products are good to post next.",
    helps: "You always have an idea ready, and the same product isn't posted too often." },
  { id: "studio-week", area: "studio", jobs: ["sales"], needs: MY_POSTS, title: "Plan a week of posts at once",
    what: "Plan my week proposes 3, 5 or 7 posts and puts them on the Calendar together. Announcements, such as New Year, have the same green and chocolate look.",
    helps: "A few minutes of planning covers the whole week." },

  // Reviews
  { id: "reviews-page", area: "reviews", jobs: ["sales"], title: "Approve customer reviews",
    what: "New reviews wait on the Reviews page. Approve one and it shows on the product in the shop. The menu shows how many are waiting, as it does for orders and messages.",
    helps: "Good reviews reach customers, and you see what is waiting without opening each page." },

  // Dashboard
  { id: "dashboard-day", area: "dashboard", jobs: [], title: "A page for today's work",
    what: "The Dashboard shows today's sales and money received next to the same day last week, and a to-do list: payments to approve, low stock, messages, late credit and late deliveries.",
    helps: "In the morning, one page tells you what needs you." },
  { id: "dashboard-orders", area: "dashboard", jobs: [], title: "Orders to send",
    what: "Paid online orders wait in one list, with a button to mark them as sent or picked up.",
    helps: "No paid order is forgotten." },

  // Analytics
  { id: "analytics-numbers", area: "analytics", jobs: [], title: "Sales and profit you can trust",
    what: "An online order counts once it is paid or sent, refunds no longer count, and profit uses the cost of the exact size or colour sold. The Dashboard follows the same rules.",
    helps: "You decide on real numbers. Some totals may be lower than before for this reason." },
  { id: "analytics-overview", area: "analytics", jobs: [], title: "A new Overview",
    what: "It lists what needs attention, such as best sellers running out, old credit and missing cost prices, and compares this month with the same days of last month.",
    helps: "You see the important points first, without reading every table." },
  { id: "analytics-goal", area: "analytics", jobs: [], needs: ["sales_goals", "*"], title: "A monthly sales goal",
    what: "Set a goal for the month and follow it on the Dashboard and in Analytics.",
    helps: "You know early if the month is on track." },

  // Expenses
  { id: "expenses-page", area: "expenses", jobs: [], needs: ["expense_budgets", "*"], title: "Expenses with a true profit",
    what: "Each expense shows how it was paid, who was paid, who added it and if the receipt is missing. Payments for stock have their own category, because goods lower the profit when they sell. Monthly budgets are shared by all admins.",
    helps: "You see what the business really costs, and no payment is counted twice." },
  { id: "expenses-bills", area: "expenses", jobs: [], needs: ["expense_bills", "id"], title: "Regular bills remind you",
    what: "Add rent, salaries or internet once. Each bill comes back on its due day on Expenses, the Dashboard and the Calendar, with a reminder. Press Paid and it is recorded as an expense.",
    helps: "No bill is forgotten or paid twice, and you type much less." },
  { id: "expenses-drawer", area: "pos", jobs: ["sales"], needs: ["expenses", "from_drawer"], title: "Cash expenses in the POS",
    what: "Paid a moto or cleaning from the drawer? Press Cash expense in the POS and take a photo of the receipt: the amount and the shop are filled in for you to check. Close the day then takes it off the cash by itself.",
    helps: "The cash is right at closing, and nobody has to remember what was paid." },

  // Staff
  { id: "staff-menu", area: "staff", jobs: ["sales", "stock"], needs: SAFE_ACCESS, title: "Everyone sees the pages for their own job",
    what: "The menu shows only the pages you can use, and you go straight to work after signing in. Approving eGift Cards, changing the amount of an order and deleting orders are now for admins only.",
    helps: "Less to search through, and no mistakes with money by accident." },
  { id: "staff-team", area: "staff", jobs: [], needs: SAFE_ACCESS, title: "A clear team page",
    what: "Give each person one job and a branch, invite someone by email, pause access and give it back. A history shows every change.",
    helps: "You always know who can do what, and can stop access in one tap." },
  { id: "staff-limits", area: "staff", jobs: [], needs: ["staff_discount_limits", "*"], title: "A discount limit for each seller",
    what: "Choose the largest discount each person can give. Anything above it waits for you in Payment Approvals, with the items and the reason.",
    helps: "Sellers can help customers, and big discounts stay your decision." },
  { id: "staff-results", area: "staff", jobs: [], needs: ["staff_days_off", "id"], title: "Results for each person",
    what: "Open a person on the Staff page to see their POS sales, the discounts they gave and the cash difference at closing, for this month or last month. Days off are approved on the same page.",
    helps: "You can thank people for good work, and spot a problem early." },
  { id: "staff-costs", area: "staff", jobs: [], title: "Cost prices are private",
    what: "Only admins and stock managers can see cost prices. Shoppers and sellers cannot.",
    helps: "Your margins stay inside the business." },

  // Settings
  { id: "settings-page", area: "settings", jobs: [], needs: ["business_settings", "opening_hours"], title: "Settings that work together",
    what: "One Save for the whole page, and the phone, email and address are written once for the website, receipts and emails. You can also set opening hours, free delivery from an amount and the pay code.",
    helps: "Customers see the same correct details everywhere." },
  { id: "settings-safety", area: "settings", jobs: [], needs: ["settings_history", "*"], title: "Backups, history and early warnings",
    what: "A full copy is saved to Google Drive every Sunday. Settings shows who changed what, and you get an alert if Google Drive stops or Supabase is 80% full.",
    helps: "Nothing gets lost, and you hear about a problem before it stops the shop." },
  { id: "invoices-correct", area: "pos", jobs: ["sales"], needs: ["invoice_payments", "id"], title: "Invoices, quotes and receipts that are always right",
    what: "The Invoices page starts with what still has to be sent or paid. VAT is counted once, each payment is saved with its date, and one search finds any document.",
    helps: "Customers get a clear document with how to pay on it, and you see at once who is late." },
  { id: "invoices-send", area: "pos", jobs: ["sales"], needs: ["document_links", "invoice_id"], title: "Send a quote or invoice in two taps",
    what: "Send writes the WhatsApp message or email for you, with a private link. The customer opens the document there, accepts a quote and sees how to pay. You can ask for a deposit and send a reminder.",
    helps: "Customers answer faster, and you see who opened the document and who still has to pay." },
  { id: "invoices-sale", area: "pos", jobs: ["sales"], needs: ["order_items", "to_give"], title: "An accepted quote becomes a sale in one press",
    what: "Press Make the invoice on an accepted quote or proforma. The sale, the stock, a deposit and the credit follow, and the total stays the same. Pieces that are missing do not stop the sale: they wait under Goods to hand over.",
    helps: "Nothing is typed twice, and you always know who still has to get something." },
];

export const DEFAULT_SUBJECT = "What's new in the DreamNest admin";
export const DEFAULT_MESSAGE = `We have improved the tools we work with every day. Below you'll find what changed in the parts you use, and how it makes your work easier.

If something isn't clear or doesn't work as described, reply to this email.`;

/** Is a table with this column in the database? Only a clear "it does not exist" counts as no. */
async function exists([table, column]: [string, string]): Promise<boolean> {
  // The generated database types do not know every table yet.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase.from as any)(table).select(column).limit(1);
  return !["PGRST205", "PGRST204", "42P01", "42703"].includes(error?.code ?? "");
}

/** Whether team emails can be saved, and which updates the team cannot see yet because their database update was not run. */
export async function loadReadiness(): Promise<{ canSave: boolean; notLive: string[] }> {
  const needs = [...new Set(UPDATE_LIBRARY.flatMap((u) => (u.needs ? [u.needs.join(".")] : [])))];
  const [canSave, ...found] = await Promise.all([
    exists(["campaigns", "team_updates"]), ...needs.map((n) => exists(n.split(".") as [string, string])),
  ]);
  const missing = needs.filter((_, i) => !found[i]);
  return { canSave, notLive: UPDATE_LIBRARY.filter((u) => u.needs && missing.includes(u.needs.join("."))).map((u) => u.id) };
}

export const plain = ({ id, area, title, what, helps, jobs }: TeamUpdate): TeamUpdate => ({ id, area, title, what, helps, jobs });
