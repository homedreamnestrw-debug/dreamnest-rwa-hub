import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Download, Pencil, Plus, Search, Trash2, Upload } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { parseCSV, serializeCSV } from "@/lib/csv";
import type { Tables, TablesInsert } from "@/integrations/supabase/types";
import { BUSINESS_TYPES, SOURCES, businessTypeLabel } from "./constants";

export type BusinessContact = Tables<"business_contacts">;

const emptyForm = {
  company_name: "",
  contact_name: "",
  email: "",
  phone: "",
  business_type: "hotel",
  source: "Website",
  collected_on: new Date().toISOString().slice(0, 10),
  notes: "",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function BusinessContacts() {
  const [contacts, setContacts] = useState<BusinessContact[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<BusinessContact | null>(null);
  const [form, setForm] = useState(emptyForm);
  const fileRef = useRef<HTMLInputElement>(null);

  const fetchData = async () => {
    const { data, error } = await supabase.from("business_contacts").select("*").order("company_name");
    if (error) toast({ title: "Could not load contacts", description: error.message, variant: "destructive" });
    setContacts(data || []);
    setLoading(false);
  };

  useEffect(() => { fetchData(); }, []);

  const openNew = () => { setEditing(null); setForm(emptyForm); setDialogOpen(true); };
  const openEdit = (c: BusinessContact) => {
    setEditing(c);
    setForm({
      company_name: c.company_name,
      contact_name: c.contact_name || "",
      email: c.email,
      phone: c.phone || "",
      business_type: c.business_type,
      source: c.source || "",
      collected_on: c.collected_on || "",
      notes: c.notes || "",
    });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    const email = form.email.trim().toLowerCase();
    if (!form.company_name.trim() || !EMAIL_RE.test(email)) {
      toast({ title: "Company name and a valid email are required", variant: "destructive" });
      return;
    }
    const payload: TablesInsert<"business_contacts"> = {
      company_name: form.company_name.trim(),
      contact_name: form.contact_name.trim() || null,
      email,
      phone: form.phone.trim() || null,
      business_type: form.business_type,
      source: form.source.trim() || null,
      collected_on: form.collected_on || null,
      notes: form.notes.trim() || null,
    };
    const { error } = editing
      ? await supabase.from("business_contacts").update(payload).eq("id", editing.id)
      : await supabase.from("business_contacts").insert(payload);
    if (error) {
      const dup = error.code === "23505";
      toast({ title: dup ? "This email is already in your list" : "Error", description: dup ? undefined : error.message, variant: "destructive" });
      return;
    }
    toast({ title: editing ? "Contact updated" : "Contact added" });
    setDialogOpen(false);
    fetchData();
  };

  const handleDelete = async (c: BusinessContact) => {
    if (!confirm(`Delete ${c.company_name}? Past campaign history stays.`)) return;
    const { error } = await supabase.from("business_contacts").delete().eq("id", c.id);
    if (error) { toast({ title: "Error", description: error.message, variant: "destructive" }); return; }
    toast({ title: "Contact deleted" });
    fetchData();
  };

  const handleImport = async (file: File) => {
    const rows = parseCSV(await file.text());
    const existing = new Set(contacts.map((c) => c.email.toLowerCase()));
    const seen = new Set<string>();
    const pick = (r: Record<string, string>, ...keys: string[]) => {
      for (const k of keys) {
        const hit = Object.keys(r).find((h) => h.trim().toLowerCase().replace(/[\s-]+/g, "_") === k);
        if (hit && r[hit]?.trim()) return r[hit].trim();
      }
      return "";
    };
    const validTypes = new Set(BUSINESS_TYPES.map((t) => t.value));
    const toInsert: TablesInsert<"business_contacts">[] = [];
    let skipped = 0;
    for (const r of rows) {
      const email = pick(r, "email", "e_mail").toLowerCase();
      const company = pick(r, "company_name", "company", "business", "name");
      if (!company || !EMAIL_RE.test(email) || existing.has(email) || seen.has(email)) { skipped++; continue; }
      seen.add(email);
      const type = pick(r, "business_type", "type").toLowerCase();
      toInsert.push({
        company_name: company,
        contact_name: pick(r, "contact_name", "contact", "contact_person") || null,
        email,
        phone: pick(r, "phone", "telephone", "tel") || null,
        business_type: validTypes.has(type) ? type : "other",
        source: pick(r, "source") || "Imported list",
        notes: pick(r, "notes") || null,
      });
    }
    if (toInsert.length === 0) {
      toast({ title: "Nothing to import", description: `${skipped} row(s) skipped (missing company/email or already in the list).` });
      return;
    }
    const { error } = await supabase.from("business_contacts").insert(toInsert);
    if (error) { toast({ title: "Import failed", description: error.message, variant: "destructive" }); return; }
    toast({ title: `Imported ${toInsert.length} contact(s)`, description: skipped ? `${skipped} row(s) skipped.` : undefined });
    fetchData();
  };

  const downloadTemplate = () => {
    const csv = serializeCSV(
      [{ company_name: "Kigali Heights Apartments", contact_name: "Jean", email: "info@example.com", phone: "+250 788 000 000", business_type: "apartment", source: "Website", notes: "" }],
      ["company_name", "contact_name", "email", "phone", "business_type", "source", "notes"],
    );
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "business-contacts-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) =>
      (typeFilter === "all" || c.business_type === typeFilter) &&
      (!q || [c.company_name, c.contact_name, c.email, c.phone].some((v) => (v || "").toLowerCase().includes(q))),
    );
  }, [contacts, search, typeFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search contacts..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
        </div>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            {BUSINESS_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="flex gap-2 ml-auto">
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImport(f); e.target.value = ""; }} />
          <Button variant="ghost" size="sm" onClick={downloadTemplate}><Download className="h-4 w-4 mr-1" /> CSV template</Button>
          <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4 mr-1" /> Import CSV</Button>
          <Button size="sm" onClick={openNew}><Plus className="h-4 w-4 mr-1" /> Add contact</Button>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Only add emails that the business published for contact (website, Google, Instagram...) or gave you. Note where you found each one.
      </p>

      <div className="rounded-md border overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Company</TableHead>
              <TableHead>Contact</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Source</TableHead>
              <TableHead className="w-24">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">Loading...</TableCell></TableRow>
            ) : filtered.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">No business contacts yet</TableCell></TableRow>
            ) : filtered.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="font-medium">
                  {c.company_name}
                  {c.unsubscribed_at && <Badge variant="secondary" className="ml-2">Unsubscribed</Badge>}
                </TableCell>
                <TableCell>{c.contact_name || "—"}</TableCell>
                <TableCell className="break-all">{c.email}</TableCell>
                <TableCell>{c.phone || "—"}</TableCell>
                <TableCell>{businessTypeLabel(c.business_type)}</TableCell>
                <TableCell className="text-sm">
                  {c.source || "—"}
                  {c.collected_on && <div className="text-xs text-muted-foreground">{new Date(c.collected_on).toLocaleDateString("en-GB")}</div>}
                </TableCell>
                <TableCell>
                  <div className="flex gap-1">
                    <Button variant="ghost" size="icon" aria-label="Edit" onClick={() => openEdit(c)}><Pencil className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" aria-label="Delete" onClick={() => handleDelete(c)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit business contact" : "New business contact"}</DialogTitle>
            <DialogDescription>Hotels, apartments, offices and other businesses you want to email offers to.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div><Label>Company name *</Label><Input value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} placeholder="Kigali Heights Apartments" /></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div><Label>Contact person</Label><Input value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })} placeholder="Used in the greeting" /></div>
              <div>
                <Label>Type</Label>
                <Select value={form.business_type} onValueChange={(v) => setForm({ ...form, business_type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{BUSINESS_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div><Label>Email *</Label><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
              <div><Label>Phone</Label><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label>Where you found the email</Label>
                <Input list="contact-sources" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} />
                <datalist id="contact-sources">{SOURCES.map((s) => <option key={s} value={s} />)}</datalist>
              </div>
              <div><Label>Date found</Label><Input type="date" value={form.collected_on} onChange={(e) => setForm({ ...form, collected_on: e.target.value })} /></div>
            </div>
            <div><Label>Notes</Label><Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} /></div>
            {editing?.unsubscribed_at && (
              <p className="text-sm text-muted-foreground">
                This contact unsubscribed on {new Date(editing.unsubscribed_at).toLocaleDateString("en-GB")} and will not receive campaigns.
              </p>
            )}
            <Button onClick={handleSave} className="w-full">{editing ? "Save changes" : "Add contact"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
