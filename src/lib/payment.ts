/**
 * DreamNest's Mobile Money pay code (eKash, Rwanda's national interoperable payment system).
 * Customers can pay it from either MTN MoMo or Airtel Money.
 * Change it here and every storefront payment screen follows.
 */
export const PAY_CODE = "23001518";
export const PAY_CODE_NAME = "DREAMNEST";
export const PAY_CODE_NETWORKS = "MTN MoMo or Airtel Money";
/** MTN MoMo shortcut: dial to pay the code directly. */
export const MTN_PAY_USSD = `*182*8*1*${PAY_CODE}#`;
