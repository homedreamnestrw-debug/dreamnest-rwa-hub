import html2canvas from "html2canvas";
import jsPDF from "jspdf";

/**
 * A picture of the card at its full size. On the page the card is shrunk with a scale, and html2canvas then puts
 * full-size letters at shrunken places, so the words overlap. It gets a copy that is not shrunk instead.
 */
async function snapshot(el: HTMLElement) {
  const copy = el.cloneNode(true) as HTMLElement;
  // Square corners, so a printed card has no white or black corners.
  Object.assign(copy.style, { position: "fixed", left: "-20000px", top: "0", transform: "none", borderRadius: "0", boxShadow: "none" });
  copy.setAttribute("aria-hidden", "true");
  // html2canvas finds the height of the letters with a small picture beside a text, and our styles make every
  // picture a block: all text then lands too low. This is only for that picture.
  const style = document.createElement("style");
  style.textContent = "body > div > img { display: inline !important; }";
  document.head.appendChild(style);
  document.body.appendChild(copy);
  try {
    await document.fonts?.ready;
    await Promise.all([...copy.querySelectorAll("img")].map((img) => img.decode().catch(() => undefined)));
    return await html2canvas(copy, { scale: 3, backgroundColor: "#F8F5EF", useCORS: true, logging: false, windowWidth: 1280, windowHeight: 900, scrollX: 0, scrollY: 0 });
  } finally {
    copy.remove();
    style.remove();
  }
}
const fileName = (code: string | null) => `DreamNest-eGift${code ? `-${code}` : ""}`;

export async function downloadVoucherPng(el: HTMLElement, code: string | null) {
  const canvas = await snapshot(el);
  const link = document.createElement("a");
  link.download = `${fileName(code)}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}

export async function downloadVoucherPdf(el: HTMLElement, code: string | null) {
  const canvas = await snapshot(el);
  // Keeps the card's 1050x700 ratio at 210x140mm.
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: [210, 140] });
  pdf.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, 210, 140);
  pdf.save(`${fileName(code)}.pdf`);
}
