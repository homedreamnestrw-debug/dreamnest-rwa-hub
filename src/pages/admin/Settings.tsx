import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, ChevronRight, Search } from "lucide-react";
import { GoogleDriveCard } from "@/components/admin/GoogleDriveCard";
import { Backup } from "@/components/admin/settings/Backup";
import { Devices } from "@/components/admin/settings/Devices";
import { DriveBackup } from "@/components/admin/settings/DriveBackup";
import { HistorySection } from "@/components/admin/settings/HistorySection";
import { UsageSection } from "@/components/admin/settings/UsageSection";
import { EditingProvider } from "@/components/admin/settings/parts";
import { EmailBlock, ReceiptsSection, ReferralSection, SellingSection, ShopSection, TextsSection } from "@/components/admin/settings/sections";
import { LoadState } from "@/components/admin/stock/LoadState";
import { PushToggle } from "@/components/PushToggle";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useIsMobile } from "@/hooks/use-mobile";
import { toast } from "@/hooks/use-toast";
import { useHideAdminBottomNav } from "@/hooks/useHideAdminBottomNav";
import { useLeaveWarning } from "@/hooks/useLeaveWarning";
import { changes, loadSettings, problems, saveSettings, toSave, type Draft, type Loaded, type SectionId } from "@/lib/shopSettings";
import { dialCode } from "@/lib/payment";
import { cn } from "@/lib/utils";

/** `find` holds other words people look for. */
const SECTIONS: { id: SectionId; title: string; about: string; find: string }[] = [
  { id: "shop", title: "Shop details", about: "Name, address, phone, hours", find: "business email whatsapp city country contact opening hours closed holiday" },
  { id: "selling", title: "Selling online", about: "Shop open, delivery, pay code", find: "coming soon close egift gift voucher fee free momo mobile money airtel payment" },
  { id: "receipts", title: "Receipts and VAT", about: "Logo, texts, VAT", find: "invoice tax tin footer header tagline finance" },
  { id: "texts", title: "Website texts", about: "Home, About, Contact, legal", find: "hero newsletter terms privacy instagram tiktok facebook social footer" },
  { id: "referral", title: "Referral points", about: "Reward for sending customers", find: "loyalty percent" },
  { id: "connections", title: "Connections", about: "Google Drive, shop email", find: "receipts photos smtp mailbox password port test" },
  { id: "backup", title: "Backup", about: "Weekly to Drive, download", find: "export excel csv json data copy sunday" },
  { id: "usage", title: "Supabase usage", about: "Space left on the free plan", find: "database storage limit full plan egress 80%" },
  { id: "history", title: "History", about: "Who changed what", find: "changes log audit" },
  { id: "devices", title: "Alerts and devices", about: "Notifications, sign-ins", find: "push security session password sign out" },
];
/** Names of the old tabs, still used by links. */
const OLD_TABS: Record<string, SectionId> = { business: "shop", finance: "connections", loyalty: "referral", email: "connections", receipt: "receipts", website: "texts", security: "devices" };

const REFRESH = [["website-content"], ["shop-enabled"], ["business-settings-public"], ["business-settings"]];

export default function Settings() {
  const [params, setParams] = useSearchParams();
  const client = useQueryClient();
  const isMobile = useIsMobile();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notSaved, setNotSaved] = useState<string | null>(null);
  /** What waits for a yes on a new pay code: a normal save, or one that also writes the website. */
  const [checkPay, setCheckPay] = useState<"save" | "everywhere" | null>(null);
  const [search, setSearch] = useState("");
  const top = useRef<HTMLDivElement>(null);

  const tab = params.get("tab") ?? "";
  const asked = SECTIONS.find((s) => s.id === (OLD_TABS[tab] ?? tab));
  // A computer shows the list and a section side by side, a phone one after the other.
  const section = asked ?? (isMobile ? null : SECTIONS[0]);
  const open = (id: SectionId | null) => {
    setParams(id ? { tab: id } : {});
    top.current?.scrollIntoView({ block: "start" });
  };

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const fresh = await loadSettings();
      setLoaded(fresh);
      setDraft(fresh.draft);
    } catch (e) {
      console.error("settings", e);
      setFailed(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // Back from Google after connecting Drive for expense receipts
  useEffect(() => {
    const drive = params.get("drive");
    if (!drive) return;
    if (drive === "connected") toast({ title: "Google Drive connected", description: "Receipts and the weekly backup are saved there." });
    else toast({ title: "Google Drive not connected", description: params.get("drive_message") || "Please try again.", variant: "destructive" });
    setParams({ tab: "connections" }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changed = useMemo(() => (loaded && draft ? changes(loaded.draft, draft) : []), [loaded, draft]);
  const wrong = useMemo(() => (draft ? problems(draft) : {}), [draft]);
  const dirty = changed.length > 0;
  useLeaveWarning(dirty);
  useHideAdminBottomNav(dirty && isMobile);

  const editing = useMemo(() => draft && {
    draft, problems: wrong,
    set: (field: keyof Draft["values"], value: string | boolean) => setDraft((d) => d && { ...d, values: { ...d.values, [field]: value } }),
    setText: (key: string, value: string) => setDraft((d) => d && { ...d, texts: { ...d.texts, [key]: value } }),
  }, [draft, wrong]);

  const problem = Object.values(wrong)[0];
  const newPay = !!loaded && !!draft && (["pay_code", "pay_code_name"] as const).some((f) => loaded.draft.values[f] !== draft.values[f]);
  const save = async (everywhere = false) => {
    if (!loaded || !draft || saving) return;
    if (problem) {
      toast({ title: "Please correct this first", description: problem, variant: "destructive" });
      return;
    }
    setSaving(true);
    setNotSaved(null);
    try {
      await saveSettings(loaded.id, toSave(loaded.draft, draft, everywhere));
      toast({ title: "Settings saved", duration: 3000 });
      REFRESH.forEach((queryKey) => void client.invalidateQueries({ queryKey }));
      await load();
    } catch (e) {
      // What was typed stays on the page, so saving can be tried again.
      const reason = (e as { message?: string })?.message ?? "Check the internet connection and try again.";
      setNotSaved(`Not everything was saved. ${reason}`);
      if (everywhere) toast({ title: "Not everything was saved", description: reason, variant: "destructive" });
    }
    setSaving(false);
  };

  if (!draft || !loaded || !editing) return <LoadState loading={!failed} problem="The settings could not be loaded." retry={load} />;

  const words = search.trim().toLowerCase();
  const found = SECTIONS.filter((s) => `${s.title} ${s.about} ${s.find}`.toLowerCase().includes(words));
  const changedIn = new Set(changed.map((c) => c.section));

  const body: Record<SectionId, JSX.Element> = {
    shop: <ShopSection saved={loaded.draft} saving={saving} onUseEverywhere={() => (newPay ? setCheckPay("everywhere") : save(true))} />,
    selling: <SellingSection />,
    receipts: <ReceiptsSection />,
    texts: <TextsSection />,
    referral: <ReferralSection />,
    connections: <><GoogleDriveCard /><EmailBlock /></>,
    backup: <><DriveBackup /><Backup /></>,
    usage: <UsageSection />,
    history: <HistorySection />,
    devices: <><PushToggle description="Get alerts on this device for new orders, low stock, payments and messages, even when DreamNest is closed." /><Devices /></>,
  };

  return (
    <EditingProvider value={editing}>
      <div ref={top} className={cn("space-y-4", dirty && "pb-28")}>
        <div className="flex flex-wrap items-center gap-3">
          {isMobile && section && (
            <Button variant="ghost" size="icon" aria-label="Back to all settings" onClick={() => open(null)}><ArrowLeft className="h-5 w-5" /></Button>
          )}
          <h1 className="mr-auto font-serif text-2xl font-semibold">{isMobile && section ? section.title : "Settings"}</h1>
          {(!isMobile || !section) && (
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a setting" aria-label="Find a setting" className="bg-card pl-9" />
            </div>
          )}
        </div>

        <div className="grid items-start gap-4 md:grid-cols-[230px_minmax(0,1fr)]">
          {(!isMobile || !section) && (
            <nav aria-label="Settings" className="rounded-xl border bg-card p-2">
              {found.map((s) => (
                <button key={s.id} type="button" aria-current={section?.id === s.id ? "page" : undefined} onClick={() => open(s.id)}
                  className={cn("flex min-h-12 w-full items-center gap-2 rounded-lg px-3 py-2 text-left hover:bg-muted", section?.id === s.id && "bg-muted")}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{s.title}</span>
                    <span className="block text-xs text-muted-foreground">{s.about}</span>
                  </span>
                  {changedIn.has(s.id) && <span className="text-xs font-medium text-primary">Changed</span>}
                  <ChevronRight className="h-4 w-4 text-muted-foreground md:hidden" aria-hidden />
                </button>
              ))}
              {!found.length && <p className="p-3 text-sm text-muted-foreground">Nothing found for "{search}".</p>}
            </nav>
          )}
          {section && <div className="max-w-3xl space-y-4">{body[section.id]}</div>}
        </div>

        {dirty && (
          <div role="region" aria-label="Changes not saved" className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] z-40 flex md:left-auto md:right-6 md:w-[34rem] flex-wrap items-center gap-2 rounded-xl bg-primary p-3 text-primary-foreground shadow-lg sm:px-4">
            <p className="min-w-0 flex-1 basis-full text-sm font-medium sm:basis-0">
              {changed.length === 1 ? "1 change" : `${changed.length} changes`} not saved: {changed.slice(0, 3).map((c) => c.label).join(", ")}{changed.length > 3 && " and more"}
              {(problem || notSaved) && <span role="alert" className="block font-normal">{problem ? `${problem}.` : notSaved}</span>}
            </p>
            <Button variant="ghost" size="sm" disabled={saving} onClick={() => { setDraft(loaded.draft); setNotSaved(null); }}>Undo</Button>
            <Button variant="secondary" size="sm" disabled={saving || !!problem} onClick={() => (newPay ? setCheckPay("save") : save())}>{saving ? "Saving" : "Save"}</Button>
          </div>
        )}
      </div>
      <AlertDialog open={checkPay !== null} onOpenChange={(on) => !on && setCheckPay(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Is this pay code right?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>From now on customers send their money here. Dial it yourself first and check the name.</p>
                <p className="font-mono text-lg font-semibold text-foreground">{dialCode(String(draft.values.pay_code).trim())}</p>
                <p>Name: <span className="font-medium text-foreground">{draft.values.pay_code_name}</span></p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Go back</AlertDialogCancel>
            <AlertDialogAction onClick={() => save(checkPay === "everywhere")}>Yes, save it</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </EditingProvider>
  );
}
