import axios from 'axios';
import { cached, MINUTE } from '../cache';
import { consumeQuota } from '../quota';

export interface CoinPrice {
  id: string;
  name: string;
  symbol: string;
  price: number;
  change24h: number | null;
  image: string;
  marketCap: number;
}

// Map display names to CoinGecko IDs
const COIN_ID_MAP: Record<string, string> = {
  bitcoin: 'bitcoin',
  ethereum: 'ethereum',
  solana: 'solana',
  bnb: 'binancecoin',
  xrp: 'ripple',
  dogecoin: 'dogecoin',
};

// `live` is false when the static fallback is returned, so callers (the AI insight) never
// treat placeholder prices as real market data.
export const getCoinPrices = async (coins: string[]): Promise<{ prices: CoinPrice[]; live: boolean }> => {
  // Sorted so the cache key depends only on which coins were chosen, not their order
  // (CoinGecko sorts the response by market cap either way).
  const ids = [...new Set(coins.map((c) => COIN_ID_MAP[c.toLowerCase()]).filter(Boolean))]
    .sort()
    .join(',');

  if (!ids) return { prices: [], live: false };

  try {
    const prices = await cached(`coingecko:prices:${ids}`, 5 * MINUTE, async (): Promise<CoinPrice[]> => {
      consumeQuota('coingecko');
      const { data } = await axios.get('https://api.coingecko.com/api/v3/coins/markets', {
        params: {
          vs_currency: 'usd',
          ids,
          order: 'market_cap_desc',
          sparkline: false,
        },
        headers: {
          'x-cg-demo-api-key': process.env.COINGECKO_API_KEY,
        },
      });

      return data.map((coin: any) => ({
        id: coin.id,
        name: coin.name,
        symbol: coin.symbol.toUpperCase(),
        price: coin.current_price,
        change24h: coin.price_change_percentage_24h,
        image: coin.image,
        marketCap: coin.market_cap,
      }));
    });
    return { prices, live: true };
  } catch {
    return { prices: getFallbackCoins(coins), live: false };
  }
};

// Returns [[timestamp_ms, price], ...] for the last 7 days (daily interval)
const KNOWN_COIN_IDS = new Set(Object.values(COIN_ID_MAP));

export const getCoinChart = async (coinId: string): Promise<[number, number][]> => {
  // Only supported coins: keeps the cache bounded and avoids spending quota on arbitrary ids
  if (!KNOWN_COIN_IDS.has(coinId)) return [];

  try {
    return await cached(`coingecko:chart:${coinId}`, 30 * MINUTE, async () => {
      consumeQuota('coingecko');
      const { data } = await axios.get(
        `https://api.coingecko.com/api/v3/coins/${coinId}/market_chart`,
        {
          params: { vs_currency: 'usd', days: 7, interval: 'daily' },
          headers: { 'x-cg-demo-api-key': process.env.COINGECKO_API_KEY },
        }
      );
      return data.prices as [number, number][];
    });
  } catch {
    return [];
  }
};

const getFallbackCoins = (coins: string[]) => {
  const fallback: Record<string, CoinPrice> = {
    bitcoin:  { id: 'bitcoin',      name: 'Bitcoin',  symbol: 'BTC', price: 60000, change24h: 0, image: '', marketCap: 1_200_000_000_000 },
    ethereum: { id: 'ethereum',     name: 'Ethereum', symbol: 'ETH', price: 3000,  change24h: 0, image: '', marketCap: 360_000_000_000  },
    solana:   { id: 'solana',       name: 'Solana',   symbol: 'SOL', price: 140,   change24h: 0, image: '', marketCap: 60_000_000_000   },
    binancecoin: { id: 'binancecoin', name: 'BNB',    symbol: 'BNB', price: 380,   change24h: 0, image: '', marketCap: 58_000_000_000   },
    ripple:   { id: 'ripple',       name: 'XRP',      symbol: 'XRP', price: 0.5,   change24h: 0, image: '', marketCap: 27_000_000_000   },
    dogecoin: { id: 'dogecoin',     name: 'Dogecoin', symbol: 'DOGE',price: 0.1,   change24h: 0, image: '', marketCap: 14_000_000_000   },
  };

  return coins
    .map((c) => COIN_ID_MAP[c.toLowerCase()])
    .filter(Boolean)
    .map((id) => fallback[id])
    .filter(Boolean);
};
