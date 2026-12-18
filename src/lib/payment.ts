/**
 * DreamNest's Mobile Money pay code (eKash, Rwanda's national interoperable payment system).
 * The same dial code works from both MTN MoMo and Airtel Money.
 * Change it here and every storefront payment screen follows.
 */
export const PAY_CODE = "23001518";
export const PAY_CODE_NAME = "DREAMNEST LTD";
export const PAY_CODE_NETWORKS = "MTN MoMo or Airtel Money";
/** Dial code to pay, from MTN or Airtel. */
export const PAY_USSD = `*182*8*1*${PAY_CODE}#`;
