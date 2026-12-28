import { usePayDetails } from "@/hooks/usePayDetails";
import { useShopDetails } from "@/hooks/useShopDetails";
import { PAY_CODE_NETWORKS } from "@/lib/payment";

interface PayCodeInstructionsProps {
  /** Formatted amount to pay, e.g. "Rwf 85,000". */
  amount?: string;
  /** What happens after paying (last step). */
  afterPay: React.ReactNode;
  className?: string;
}

/** How to pay DreamNest's eKash pay code from MTN MoMo or Airtel Money. */
export function PayCodeInstructions({ amount, afterPay, className = "" }: PayCodeInstructionsProps) {
  const { pay, failed } = usePayDetails();
  const { phone } = useShopDetails();
  if (!pay) {
    return <p className={`text-sm text-muted-foreground ${className}`}>{failed ? `The pay code could not be loaded. Refresh the page, or call us on ${phone}.` : "Loading the pay code..."}</p>;
  }
  return (
    <div className={`space-y-2 text-sm ${className}`}>
      <p className="font-mono text-base font-semibold tracking-wide">{pay.ussd}</p>
      <p className="text-muted-foreground">
        Name: <span className="font-medium text-foreground">{pay.name}</span>
      </p>
      <p>
        Dial the code above from {PAY_CODE_NETWORKS}
        {amount ? <> and pay {amount}</> : null}.
      </p>
      <p className="text-muted-foreground">{afterPay}</p>
    </div>
  );
}
