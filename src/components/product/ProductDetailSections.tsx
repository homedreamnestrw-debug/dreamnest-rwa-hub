import { splitLabel } from "@/lib/productDetails";

function Section({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h2 className="mb-3 text-xs font-medium uppercase tracking-[0.18em] text-foreground">{title}</h2>
      <ul className="space-y-2.5">
        {items.map((item, i) => {
          const { label, text } = splitLabel(item);
          return (
            <li key={i} className="flex gap-3 text-sm leading-relaxed text-muted-foreground">
              <span aria-hidden className="mt-[0.55rem] h-1.5 w-1.5 shrink-0 rounded-full bg-[#A9824A]" />
              <span>
                {label && <span className="font-medium text-foreground">{label}: </span>}
                {text}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** "What's Included" and "Key Features" lists under the product description. */
export function ProductDetailSections({
  whatsIncluded,
  keyFeatures,
}: {
  whatsIncluded?: string[] | null;
  keyFeatures?: string[] | null;
}) {
  const included = (whatsIncluded ?? []).filter((s) => s?.trim());
  const features = (keyFeatures ?? []).filter((s) => s?.trim());
  if (included.length === 0 && features.length === 0) return null;
  return (
    <div className="space-y-6 border-t border-foreground/10 pt-6">
      <Section title="What's Included" items={included} />
      <Section title="Key Features" items={features} />
    </div>
  );
}
