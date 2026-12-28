import type jsPDF from "jspdf";

/** A phone offers to send the file, for example with WhatsApp; a computer saves it. */
export async function sharePdf(pdf: jsPDF, name: string, title: string) {
  const file = new File([pdf.output("blob")], name, { type: "application/pdf" });
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return;
    } catch (e) {
      if ((e as { name?: string }).name === "AbortError") return;
    }
  }
  pdf.save(name);
}
