/** Storefront price format: "Rwf 85,000". */
export const formatRwfPrice = (n: number) => `Rwf ${Math.round(n || 0).toLocaleString("en-US")}`;
