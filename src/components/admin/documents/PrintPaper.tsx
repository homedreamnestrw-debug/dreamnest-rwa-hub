import { createPortal } from "react-dom";
import type { Paper } from "@/lib/documentPaper";
import { DocumentPaper } from "./DocumentPaper";

// While this is on the page, printing gives the document alone, without the admin around it.
const STYLE = `@page { size: A4; margin: 12mm; }
@media print {
  body > *:not([data-print-paper]) { display: none !important; }
  html, body { background: #fff !important; overflow: visible !important; margin: 0 !important; padding: 0 !important; }
  [data-print-paper] { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  [data-print-paper] :is(tr, dl, section) { break-inside: avoid; }
}`;

/** The document as it goes to the printer, never seen on the screen. */
export function PrintPaper({ paper }: { paper: Paper }) {
  return createPortal(<div data-print-paper="" aria-hidden="true" className="hidden print:block"><style>{STYLE}</style><DocumentPaper paper={paper} /></div>, document.body);
}

/** Opens the print window. The name of the document becomes the name of the print job. */
export function printPaper(name: string) {
  const before = document.title;
  window.addEventListener("afterprint", () => { document.title = before; }, { once: true });
  document.title = name;
  window.print();
}
