// Fallback shop address, used only when Admin → Settings → Website Content → Contact "Address"
// (website_content.contact_address) is empty or still loading. Change the live address in admin Settings.
export const DEFAULT_SHOP_ADDRESS = "Kigali City Tower, KN 81 St, Kigali, Rwanda";

export const mapsSearchUrl = (address: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

export const mapsEmbedUrl = (address: string) =>
  `https://www.google.com/maps?q=${encodeURIComponent(address)}&output=embed`;

export const mapsDirectionsUrl = (address: string) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
