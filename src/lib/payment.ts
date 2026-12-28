/**
 * DreamNest's Mobile Money pay code (eKash, Rwanda's national interoperable payment system).
 * The same dial code works from both MTN MoMo and Airtel Money.
 * It is changed in admin Settings > Selling online. These are used only until that database update has been run.
 */
const FIRST_CODE = "23001518";
const FIRST_NAME = "DREAMNEST LTD";
export const PAY_CODE_NETWORKS = "MTN MoMo or Airtel Money";

export const dialCode = (code: string) => `*182*8*1*${code}#`;

/** What customers dial and the name they see, from the public settings. */
export const payDetails = (settings: { pay_code?: string; pay_code_name?: string }) => ({
  ussd: dialCode(settings.pay_code || FIRST_CODE),
  name: settings.pay_code_name || FIRST_NAME,
});
