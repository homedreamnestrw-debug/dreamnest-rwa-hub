import { MTN_PAY_USSD, PAY_CODE, PAY_CODE_NAME } from "@/lib/payment";

interface PayCodeInstructionsProps {
  /** Formatted amount to pay, e.g. "Rwf 85,000". */
  amount?: string;
  /** What happens after paying (last step). */
  afterPay: React.ReactNode;
  className?: string;
}

/** How to pay DreamNest's eKash pay code from MTN MoMo or Airtel Money. */
export function PayCodeInstructions({ amount, afterPay, className = "" }: PayCodeInstructionsProps) {
  return (
    <div className={`space-y-3 text-sm ${className}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-muted-foreground">eKash pay code</span>
        <span className="rounded bg-background px-2 py-0.5 font-mono text-base font-semibold tracking-wider">
          {PAY_CODE}
        </span>
        <span className="text-muted-foreground">
          Name: <span className="font-medium text-foreground">{PAY_CODE_NAME}</span>
        </span>
      </div>
      <ol className="space-y-1.5">
        <li>
          <span className="font-medium">MTN MoMo:</span> dial{" "}
          <span className="rounded bg-background px-1.5 py-0.5 font-mono font-semibold">{MTN_PAY_USSD}</span>
          {amount ? <> and pay {amount}</> : null}
        </li>
        <li>
          <span className="font-medium">Airtel Money:</span> open Airtel Money, choose Pay, enter pay code{" "}
          <span className="font-mono font-semibold">{PAY_CODE}</span>
          {amount ? <> and pay {amount}</> : null}
        </li>
        <li className="text-muted-foreground">{afterPay}</li>
      </ol>
    </div>
  );
}
