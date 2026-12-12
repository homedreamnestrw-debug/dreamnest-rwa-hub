export const BUSINESS_TYPES = [
  { value: "hotel", label: "Hotel" },
  { value: "apartment", label: "Apartment" },
  { value: "guesthouse", label: "Guesthouse / Airbnb" },
  { value: "restaurant", label: "Restaurant" },
  { value: "office", label: "Office" },
  { value: "school", label: "School" },
  { value: "hospital", label: "Hospital / Clinic" },
  { value: "other", label: "Other" },
];

export const SOURCES = ["Website", "Google Maps", "Instagram", "Facebook", "LinkedIn", "Booking.com", "Business card", "Met in person", "Existing customer"];

export const businessTypeLabel = (v: string) => BUSINESS_TYPES.find((t) => t.value === v)?.label ?? v;

export const formatRWF = (n: number) =>
  new Intl.NumberFormat("en-RW", { style: "currency", currency: "RWF", minimumFractionDigits: 0 }).format(n || 0);
