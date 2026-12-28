import { Banknote, CreditCard, Smartphone, SplitSquareHorizontal } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { usePayDetails } from "@/hooks/usePayDetails";
import { cashSuggestions, COUNTER_METHODS, formatRF, methodLabel, toAmount, type CounterMethod } from "@/lib/pos";

export type PayMode = CounterMethod | "split";

interface Props {
  mode: PayMode;
  onMode: (mode: PayMode) => void;
  /** Amount the customer pays now. */
  due: number;
  /** Split payment needs the database update and is not offered on credit sales. */
  allowSplit: boolean;
  allowReference: boolean;
  allowCashReceived: boolean;
  cashReceived: string;
  onCashReceived: (value: string) => void;
  reference: string;
  onReference: (value: string) => void;
  split: Partial<Record<CounterMethod, string>>;
  onSplit: (split: Partial<Record<CounterMethod, string>>) => void;
  splitRemaining: number;
}

const MODES: { value: PayMode; label: string; icon: typeof Banknote }[] = [
  { value: "cash", label: "Cash", icon: Banknote },
  { value: "mtn_momo", label: "MoMo", icon: Smartphone },
  { value: "airtel_money", label: "Airtel", icon: Smartphone },
  { value: "card", label: "Card", icon: CreditCard },
  { value: "split", label: "Split", icon: SplitSquareHorizontal },
];

export function PaymentPanel(props: Props) {
  const { mode, onMode, due, allowSplit, allowReference, allowCashReceived, cashReceived, onCashReceived, reference, onReference, split, onSplit, splitRemaining } = props;
  const modes = MODES.filter((m) => m.value !== "split" || allowSplit);
  const received = toAmount(cashReceived);
  const usesPhone = mode === "mtn_momo" || mode === "airtel_money";
  const splitUsesReference = mode === "split" && COUNTER_METHODS.some((m) => m !== "cash" && toAmount(split[m]) > 0);
  const { pay } = usePayDetails();

  return (
    <div className="space-y-2">
      <div role="radiogroup" aria-label="Payment method" className={cn("grid gap-1.5", modes.length === 5 ? "grid-cols-5" : "grid-cols-4")}>
        {modes.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mode === value}
            onClick={() => onMode(value)}
            className={cn(
              "flex h-12 flex-col items-center justify-center gap-0.5 rounded-md border text-xs font-medium transition-colors",
              mode === value ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/50",
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {mode === "cash" && allowCashReceived && (
        <>
          <div className="grid grid-cols-4 gap-1.5">
            {cashSuggestions(due).map((amount) => (
              <button
                key={amount}
                type="button"
                onClick={() => onCashReceived(String(amount))}
                className={cn("h-9 rounded-md bg-muted text-xs tabular-nums hover:bg-accent", received === amount && "ring-2 ring-primary")}
              >
                {amount.toLocaleString("en-US")}
              </button>
            ))}
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              aria-label="Cash received"
              placeholder="Received"
              value={cashReceived}
              onChange={(e) => onCashReceived(e.target.value)}
              className="h-9 px-2 text-sm tabular-nums"
            />
          </div>
          {received > 0 && (
            <div className={cn("flex justify-between rounded-md px-3 py-1.5 text-sm font-semibold tabular-nums", received >= due ? "bg-green-100 text-green-900" : "bg-destructive/10 text-destructive")}>
              <span>{received >= due ? "Change to give" : "Still missing"}</span>
              <span>{formatRF(Math.abs(received - due))}</span>
            </div>
          )}
        </>
      )}

      {mode === "split" && (
        <div className="space-y-1.5">
          <div className="grid grid-cols-2 gap-1.5">
            {COUNTER_METHODS.map((method) => (
              <label key={method} className="flex items-center gap-2 text-xs">
                <span className="w-11 shrink-0">{methodLabel(method).replace("MTN ", "").replace(" Money", "")}</span>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  aria-label={`${methodLabel(method)} amount`}
                  placeholder="0"
                  value={split[method] ?? ""}
                  onChange={(e) => onSplit({ ...split, [method]: e.target.value })}
                  className="h-9 px-2 text-sm tabular-nums"
                />
              </label>
            ))}
          </div>
          {splitRemaining !== 0 && (
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
              <span className="font-medium text-destructive">
                {splitRemaining > 0 ? `${formatRF(splitRemaining)} still to pay` : `${formatRF(-splitRemaining)} too much`}
              </span>
              {splitRemaining > 0 && (
                <span className="flex flex-wrap gap-2">
                  {COUNTER_METHODS.filter((m) => !toAmount(split[m])).map((m) => (
                    <button key={m} type="button" className="underline underline-offset-2" onClick={() => onSplit({ ...split, [m]: String(splitRemaining) })}>
                      Rest by {methodLabel(m).replace("MTN ", "").replace(" Money", "")}
                    </button>
                  ))}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {usesPhone && pay && (
        <p className="text-xs text-muted-foreground">
          Customer dials <span className="font-mono font-medium text-foreground">{pay.ussd}</span> ({pay.name})
        </p>
      )}
      {allowReference && (usesPhone || mode === "card" || splitUsesReference) && (
        <Input
          aria-label="Payment reference"
          placeholder="Payment reference (optional)"
          maxLength={100}
          value={reference}
          onChange={(e) => onReference(e.target.value)}
          className="h-9 text-sm"
        />
      )}
    </div>
  );
}
