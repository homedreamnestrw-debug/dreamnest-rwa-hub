import { PAY_CODE_NAME, PAY_CODE_NETWORKS, PAY_USSD } from "@/lib/payment";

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
    <div className={`space-y-2 text-sm ${className}`}>
      <p className="font-mono text-base font-semibold tracking-wide">{PAY_USSD}</p>
      <p className="text-muted-foreground">
        Name: <span className="font-medium text-foreground">{PAY_CODE_NAME}</span>
      </p>
      <p>
        Dial the code above from {PAY_CODE_NETWORKS}
        {amount ? <> and pay {amount}</> : null}.
      </p>
      <p className="text-muted-foreground">{afterPay}</p>
    </div>
  );
}
