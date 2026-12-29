import { makeOrderDocument } from "@/lib/documents";

/** The receipt of an order that was paid. It is made once; the POS makes its own receipts with the sale. */
export const autoCreateReceiptForOrder = (orderId: string) => makeOrderDocument(orderId, "receipt");
