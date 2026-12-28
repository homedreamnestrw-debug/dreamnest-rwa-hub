import { createContext, useContext, useId, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { Draft, Field } from "@/lib/shopSettings";

interface Editing {
  draft: Draft;
  problems: Partial<Record<Field, string>>;
  set: (field: Field, value: string | boolean) => void;
  setText: (key: string, value: string) => void;
}
const EditingContext = createContext<Editing | null>(null);
export const EditingProvider = EditingContext.Provider;
export function useEditing() {
  const editing = useContext(EditingContext);
  if (!editing) throw new Error("useEditing is for the Settings sections");
  return editing;
}

export function Block({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function Hint({ id, problem, children }: { id: string; problem?: string; children?: ReactNode }) {
  if (!problem && !children) return null;
  return <p id={id} className={problem ? "text-xs font-medium text-destructive" : "text-xs text-muted-foreground"}>{problem ?? children}</p>;
}

export function SettingInput({ field, label, hint, long, unit, type = "text", placeholder }: {
  field: Field; label: string; hint?: ReactNode; long?: boolean; unit?: string; type?: "text" | "email" | "tel" | "number"; placeholder?: string;
}) {
  const { draft, problems, set } = useEditing();
  const id = useId();
  const shared = {
    id, value: String(draft.values[field] ?? ""), placeholder,
    "aria-invalid": !!problems[field], "aria-describedby": `${id}-hint`,
  };
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}{unit && <span className="font-normal text-muted-foreground"> ({unit})</span>}</Label>
      {long
        ? <Textarea {...shared} className="min-h-20" onChange={(e) => set(field, e.target.value)} />
        : <Input {...shared} type={type === "number" ? "text" : type} inputMode={type === "number" ? "decimal" : undefined} onChange={(e) => set(field, e.target.value)} />}
      <Hint id={`${id}-hint`} problem={problems[field]}>{hint}</Hint>
    </div>
  );
}

export function SettingSwitch({ field, label, hint }: { field: Field; label: string; hint: ReactNode }) {
  const { draft, set } = useEditing();
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <Label htmlFor={id}>{label}</Label>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      <Switch id={id} checked={draft.values[field] === true} onCheckedChange={(on) => set(field, on)} />
    </div>
  );
}

export function TextInput({ name, label, hint, long, builtIn }: { name: string; label: string; hint?: string; long?: boolean; builtIn?: string }) {
  const { draft, setText } = useEditing();
  const id = useId();
  const shared = { id, value: draft.texts[name] ?? "", placeholder: builtIn, "aria-describedby": `${id}-hint` };
  const empty = !shared.value.trim();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {long
        ? <Textarea {...shared} className="min-h-24" onChange={(e) => setText(name, e.target.value)} />
        : <Input {...shared} onChange={(e) => setText(name, e.target.value)} />}
      <Hint id={`${id}-hint`}>{empty && builtIn ? "Empty: the website shows the text in grey." : hint}</Hint>
    </div>
  );
}
