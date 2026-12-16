// Application-wide daily budget for external API calls, as a safeguard on top of the
// cache and per-user rate limits. When a provider's budget is used up, `consumeQuota`
// throws, the service treats it like any other API failure, and the dashboard shows
// its static fallback. Budgets reset at 00:00 UTC (when most provider quotas reset).
//
// Per-process and in memory: a restart resets the counts, so keep the defaults below
// the provider's real limit.

export type Provider = 'coingecko' | 'newsdata' | 'openrouter';

// Defaults leave headroom under the free tiers: CoinGecko demo ~10k calls/month,
// NewsData 200 credits/day, OpenRouter 50 free-model requests/day without credits.
const DEFAULT_DAILY_LIMITS: Record<Provider, number> = {
  coingecko: 300,
  newsdata: 150,
  openrouter: 40,
};

const ENV_VARS: Record<Provider, string> = {
  coingecko: 'COINGECKO_DAILY_LIMIT',
  newsdata: 'NEWSDATA_DAILY_LIMIT',
  openrouter: 'OPENROUTER_DAILY_LIMIT',
};

export class QuotaExceededError extends Error {
  constructor(provider: Provider) {
    super(`Daily ${provider} budget exhausted`);
  }
}

// Unset, empty or invalid values fall back to the default (an empty value must not mean 0)
const dailyLimit = (provider: Provider) => {
  const raw = process.env[ENV_VARS[provider]]?.trim();
  const fromEnv = raw ? Number(raw) : NaN;
  return Number.isInteger(fromEnv) && fromEnv >= 0 ? fromEnv : DEFAULT_DAILY_LIMITS[provider];
};

const utcDay = () => new Date().toISOString().slice(0, 10);

let day = utcDay();
const used: Record<Provider, number> = { coingecko: 0, newsdata: 0, openrouter: 0 };

// Call immediately before each outgoing request to the provider.
export const consumeQuota = (provider: Provider) => {
  const today = utcDay();
  if (today !== day) {
    day = today;
    (Object.keys(used) as Provider[]).forEach((p) => (used[p] = 0));
  }

  if (used[provider] >= dailyLimit(provider)) {
    if (used[provider] === dailyLimit(provider)) {
      console.warn(`Daily ${provider} budget (${dailyLimit(provider)}) exhausted; serving fallbacks until 00:00 UTC`);
      used[provider]++; // log once per day
    }
    throw new QuotaExceededError(provider);
  }
  used[provider]++;
};
