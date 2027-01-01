/** Preços em dólar por `sId`, definidos pelo dono; não são conversão de câmbio. */
export const SERVICE_USD_PRICES: Record<
  string,
  { priceMinUsd: number; priceMaxUsd: number }
> = {
  "mobile-app": { priceMinUsd: 2000, priceMaxUsd: 5300 },
  "fullstack-app": { priceMinUsd: 1750, priceMaxUsd: 4400 },
  "backend-dev": { priceMinUsd: 900, priceMaxUsd: 2250 },
  "frontend-dev": { priceMinUsd: 600, priceMaxUsd: 1750 },
  "devops-setup": { priceMinUsd: 450, priceMaxUsd: 1500 },
  "api-integration": { priceMinUsd: 300, priceMaxUsd: 1150 },
};
