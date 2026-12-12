import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Plus } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { BusinessContacts } from "@/components/admin/campaigns/BusinessContacts";
import { CampaignEditor, type Campaign } from "@/components/admin/campaigns/CampaignEditor";
import { CampaignDetail } from "@/components/admin/campaigns/CampaignDetail";

type Stats = { total: number; sent: number; opened: number; quotes: number };

const statusLabel: Record<string, JSX.Element> = {
  draft: <Badge variant="outline">Draft</Badge>,
  sending: <Badge className="bg-amber-500 hover:bg-amber-500">Sending</Badge>,
  sent: <Badge className="bg-green-600 hover:bg-green-600">Sent</Badge>,
};

export default function Campaigns() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "contacts" ? "contacts" : "campaigns";
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [stats, setStats] = useState<Record<string, Stats>>({});
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Campaign | null>(null);

  const fetchData = useCallback(async () => {
    const [{ data: c, error }, { data: r }] = await Promise.all([
      supabase.from("campaigns").select("*").order("created_at", { ascending: false }),
      supabase.from("campaign_recipients").select("campaign_id, status, first_opened_at, quote_requested_at, error"),
    ]);
    if (error) toast({ title: "Could not load campaigns", description: error.message, variant: "destructive" });
    setCampaigns(c || []);
    const s: Record<string, Stats> = {};
    for (const row of r || []) {
      if (row.error === "Test email") continue;
      const x = (s[row.campaign_id] ??= { total: 0, sent: 0, opened: 0, quotes: 0 });
      x.total++;
      if (row.status === "sent") x.sent++;
      if (row.first_opened_at) x.opened++;
      if (row.quote_requested_at) x.quotes++;
    }
    setStats(s);
    setLoading(false);
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const selected = campaigns.find((c) => c.id === selectedId) ?? null;

  const openNew = () => { setEditing(null); setEditorOpen(true); };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-semibold">Campaigns</h1>
          <p className="text-sm text-muted-foreground">Email promotions to businesses and newsletter subscribers, with a personal catalogue link for quote requests.</p>
        </div>
        {tab === "campaigns" && !selected && <Button onClick={openNew}><Plus className="h-4 w-4 mr-2" /> New campaign</Button>}
      </div>

      <Tabs value={tab} onValueChange={(v) => { setParams(v === "contacts" ? { tab: "contacts" } : {}); setSelectedId(null); }}>
        <TabsList>
          <TabsTrigger value="campaigns">Campaigns</TabsTrigger>
          <TabsTrigger value="contacts">Business contacts</TabsTrigger>
        </TabsList>

        <TabsContent value="campaigns" className="mt-4">
          {selected ? (
            <CampaignDetail
              key={selected.id}
              campaign={selected}
              onBack={() => setSelectedId(null)}
              onEdit={() => { setEditing(selected); setEditorOpen(true); }}
              onChanged={fetchData}
            />
          ) : (
            <div className="rounded-md border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Campaign</TableHead>
                    <TableHead>Audience</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Sent</TableHead>
                    <TableHead className="text-right">Opened link</TableHead>
                    <TableHead className="text-right">Quotes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow><TableCell colSpan={6} className="text-center py-8 text-muted-foreground">Loading...</TableCell></TableRow>
                  ) : campaigns.length === 0 ? (
                    <TableRow><TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                      No campaigns yet. Add your business contacts, then create a campaign.
                    </TableCell></TableRow>
                  ) : campaigns.map((c) => {
                    const st = stats[c.id] ?? { total: 0, sent: 0, opened: 0, quotes: 0 };
                    return (
                      <TableRow key={c.id} className="cursor-pointer" onClick={() => setSelectedId(c.id)}>
                        <TableCell>
                          <div className="font-medium">{c.name}</div>
                          <div className="text-xs text-muted-foreground">{new Date(c.created_at).toLocaleDateString("en-GB")} · {c.subject}</div>
                        </TableCell>
                        <TableCell>{c.audience === "business" ? "Business contacts" : "Newsletter"}</TableCell>
                        <TableCell>{statusLabel[c.status] ?? c.status}</TableCell>
                        <TableCell className="text-right">{st.sent} / {st.total}</TableCell>
                        <TableCell className="text-right">{st.opened}</TableCell>
                        <TableCell className="text-right">{st.quotes}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="contacts" className="mt-4">
          <BusinessContacts />
        </TabsContent>
      </Tabs>

      <CampaignEditor
        open={editorOpen}
        campaign={editing}
        onClose={() => setEditorOpen(false)}
        onSaved={(id) => { setEditorOpen(false); fetchData(); setSelectedId(id); }}
      />
    </div>
  );
}
