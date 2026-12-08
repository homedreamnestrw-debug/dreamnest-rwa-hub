# DreamNest roadmap

## POS sale completion
- [x] Default to the primary active branch and display only selected-branch stock
- [x] Save order, items, receipt, payments and stock in one transaction; notify only on success
- [x] Remove false notifications for missing orders #201 and #202
- [x] Verify checkout, stock deduction and failure rollback with transaction-safe database tests and isolated POS interaction tests
- [ ] Live signed-in POS sale → Orders / Invoices / Dashboard check — blocked because this externally managed Supabase connection cannot provide a test sign-in

## Creative Studio luxury frames
- [x] Refine square rounded picture boxes, compact inline branding and adjustable text sizes
- [x] Editable poster price without currency prefix and bottom shop address
- [x] Verify both refined templates and exports — isolated desktop/phone rendering, PNG/JPG downloads and price/layout tests passed
- [x] Emerald Silk and Espresso Gold frames with title beneath the header
- [x] Optional editable description / feature pillars, shared images and export
- [x] Preserve details and template-specific positions while switching; isolated desktop/mobile rendering and PNG export verified
- [ ] Signed-in Creative Studio check — unavailable because this project's Supabase sign-in is externally managed

## Business Calendar & Task Manager

### Done (Phase 1)
- Calendar events + tasks tables with access rules (admin sees all, staff sees own/assigned)
- Calendar page at /admin/calendar: month, week, day, agenda views, mini calendar, today/prev/next, drag to reschedule, colour legend
- Event create/edit form: type, dates/times, all-day, priority, assignee, colour, repeats, reminder lead time, link to invoice/PO/product/customer, notes, attachments
- Task board: To Do / In Progress / Completed / Cancelled, drag between columns, quick add, filters, sorting, one-click complete, overdue in red, repeating tasks regenerate
- Dashboard widget: today, next 5 items, overdue count, quick reminder
- Sidebar entry for admin and staff
- Bell alerts for items due in the next 24 hours + red overdue badge on the Calendar menu item

### Open (Phase 2)
- [x] Auto-events from invoice due dates, purchase order delivery dates, low stock
- [x] Preloaded recurring business reminders (monthly sales review, salaries, quarterly RDB, yearly licence/audit)
- [x] Rwanda public holidays preloaded, with no-promotions flag on 7 April
- Reminder emails, 8:00 AM Kigali daily digest, Monday overdue summary (Zoho SMTP + scheduled job)
- Automatic overdue marking in the database
- Calendar tab in Admin → Settings: default view, working hours/days, digest toggle, default reminder, staff visibility toggle

## PhotoRoom image polishing
- [x] PhotoRoom background removal with cached cutouts (Products editor + Creative Studio)
- [x] Clean up stored cutouts when a product is permanently deleted

## Order and receipt cancellation
- [x] Database synchronization, required reason, safe stock restoration, historical receipt backfill
- [x] Cancellation dialog in Orders and Invoices, paid-document cancellation, manager email alert
- [ ] Live test: one real cancellation (stock return + manager email) — needs a signed-in staff test
