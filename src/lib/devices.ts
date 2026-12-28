import { supabase } from "@/integrations/supabase/client";

export interface Device { id: string; signed_in_at: string; last_used_at: string; user_agent: string | null; ip: string | null; is_current: boolean }

const call = (name: string, args?: object) => (supabase.rpc as any)(name, args);

export async function loadDevices(): Promise<Device[]> {
  const { data, error } = await call("my_devices");
  if (error?.code === "PGRST202") throw new Error("Your devices show here after the database update has been run.");
  if (error) throw new Error("Your devices could not be loaded.");
  return data;
}

export async function signOutDevice(id: string) {
  const { error } = await call("sign_out_device", { p_id: id });
  if (error) throw new Error(error.message);
}

const first = (ua: string, names: [RegExp, string][]) => names.find(([pattern]) => pattern.test(ua))?.[1];

/** "Chrome on Android phone", from what the browser says about itself. */
export function deviceName(userAgent: string | null): { text: string; phone: boolean } {
  const ua = userAgent ?? "";
  const browser = first(ua, [[/Edg/, "Edge"], [/OPR|Opera/, "Opera"], [/SamsungBrowser/, "Samsung Internet"], [/Firefox|FxiOS/, "Firefox"], [/Chrome|CriOS/, "Chrome"], [/Safari/, "Safari"]]);
  const machine = first(ua, [[/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android phone"], [/Windows/, "Windows computer"], [/Macintosh/, "Mac"], [/CrOS/, "Chromebook"], [/Linux/, "Linux computer"]]);
  return { text: browser || machine ? [browser ?? "App", machine].filter(Boolean).join(" on ") : "Unknown device", phone: /iPhone|iPad|Android/.test(ua) };
}
