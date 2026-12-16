// Single source of truth for the preference values the app supports.
// Values are stored in these canonical spellings and in this order, so that
// cache keys built from them are stable (see services/).

export const SUPPORTED_COINS = ['Bitcoin', 'Ethereum', 'Solana', 'BNB', 'XRP', 'Dogecoin'] as const;
export const INVESTOR_TYPES = ['HODLer', 'Day Trader', 'NFT Collector', 'DeFi Explorer'] as const;
export const CONTENT_TYPES = ['Market News', 'Charts', 'Social', 'Fun'] as const;

export type Coin = (typeof SUPPORTED_COINS)[number];

// Case- and whitespace-insensitive match to a canonical value, or undefined.
export const toCanonical = <T extends string>(allowed: readonly T[], value: string): T | undefined => {
  const needle = value.trim().toLowerCase();
  return allowed.find((v) => v.toLowerCase() === needle);
};

// Canonical, de-duplicated, in allowlist order. Unknown values are dropped.
// Used on read as well, so rows saved before the allowlist existed are handled safely.
export const normalizeList = <T extends string>(allowed: readonly T[], values: readonly string[]): T[] => {
  const picked = new Set(values.map((v) => toCanonical(allowed, v)).filter((v): v is T => v !== undefined));
  return allowed.filter((v) => picked.has(v));
};

export const normalizeCoins = (coins: readonly string[]): Coin[] => normalizeList(SUPPORTED_COINS, coins);
