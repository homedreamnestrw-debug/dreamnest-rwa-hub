import { useEffect, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { Monitor, Smartphone } from "lucide-react";
import { LoadState } from "@/components/admin/stock/LoadState";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { deviceName, loadDevices, signOutDevice, type Device } from "@/lib/devices";
import { Block } from "./parts";

export function Devices() {
  const { signOut } = useAuth();
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = () => {
    setProblem(null);
    loadDevices().then(setDevices, (e: Error) => setProblem(e.message));
  };
  useEffect(load, []);

  const end = async (d: Device) => {
    if (d.is_current) return void signOut();
    setBusy(d.id);
    try {
      await signOutDevice(d.id);
      toast({ title: "Signed out", description: "An open page on that device can work for up to an hour more." });
    } catch (e) {
      toast({ title: "This device was not signed out", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
    }
    setBusy(null);
    load();
  };

  return (
    <Block title="Where you are signed in" note="Every device that uses your own account. Sign out any you do not know, then change your password.">
      {!devices || problem ? <LoadState loading={!problem} problem={problem} retry={load} /> : (
        <ul className="divide-y">
          {devices.map((d) => {
            const name = deviceName(d.user_agent);
            const Icon = name.phone ? Smartphone : Monitor;
            return (
              <li key={d.id} className="flex items-center gap-3 py-3">
                <Icon className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{name.text}</p>
                  <p className="text-xs text-muted-foreground">
                    {d.is_current ? "This device" : `Used ${formatDistanceToNow(new Date(d.last_used_at), { addSuffix: true })}`}{d.ip ? `, ${d.ip}` : ""}
                  </p>
                </div>
                <Button size="sm" variant="outline" disabled={busy === d.id} aria-label={`Sign out ${name.text}`} onClick={() => end(d)}>Sign out</Button>
              </li>
            );
          })}
        </ul>
      )}
    </Block>
  );
}
