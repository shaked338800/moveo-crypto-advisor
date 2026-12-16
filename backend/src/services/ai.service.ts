import axios from 'axios';
import { cached, MINUTE } from '../cache';
import { consumeQuota } from '../quota';

export interface MarketQuote {
  name: string;
  symbol: string;
  price: number;
  change24h: number | null;
}

export interface AiInsight {
  text: string;
  generatedAt: string | null; // ISO time the AI produced it (cache hits keep the original time)
  model: string | null;
  grounded: boolean;          // based on live market data
  isFallback: boolean;        // static tip, not AI-generated
}

// --- Model selection ---

const DEFAULT_MODELS = ['nvidia/nemotron-3.5-lightning:free', 'google/gemma-4-26b-a4b-it:free'];

// OPENROUTER_MODELS: comma-separated, in priority order; OpenRouter tries the next one when a
// model fails or is rate-limited. Only `:free` variants are accepted, so a misconfiguration can
// never spend credits.
export const resolveModels = (raw = process.env.OPENROUTER_MODELS): string[] => {
  const ids = (raw ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const free = ids.filter((id) => id.endsWith(':free'));
  if (free.length < ids.length) {
    console.warn(`Ignoring non-free OpenRouter models: ${ids.filter((id) => !id.endsWith(':free')).join(', ')}`);
  }
  return free.length > 0 ? free : DEFAULT_MODELS;
};

const MODELS = resolveModels();

// The insight is "of the day": market prices change constantly, so they are deliberately not part
// of the cache key. The UI shows when it was generated.
const GROUNDED_TTL = 6 * 60 * MINUTE;
const UNGROUNDED_TTL = 30 * MINUTE; // retry sooner for live data
const MAX_LENGTH = 700;

// --- Prompt ---

const formatUsd = (n: number) =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 4 : 2 })}`;

const formatChange = (n: number | null) => (n === null ? 'n/a' : `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`);

const buildPrompt = (coins: string[], investorType: string, market: MarketQuote[] | null) => {
  const audience = `a ${investorType} investor interested in ${coins.join(', ')}`;
  const style =
    'Write 3-4 sentences of plain text: no markdown, bullet points, headings or emojis. ' +
    `End with one actionable tip suited to a ${investorType}.`;

  if (!market) {
    return (
      `You are a crypto market commentator. Write a short, practical insight for ${audience}.\n` +
      'No live market data is available, so do not mention any prices, percentages, dates, news, ' +
      'events or statistics. Give general guidance only.\n' +
      style
    );
  }

  const lines = market.map((q) => `- ${q.name} (${q.symbol}): ${formatUsd(q.price)}, 24h change ${formatChange(q.change24h)}`);
  return (
    `You are a crypto market commentator. Write today's short insight for ${audience}.\n` +
    `Current market data (USD, from CoinGecko):\n${lines.join('\n')}\n` +
    'Use only the figures listed above. Do not state any other prices, percentages, dates, news, ' +
    'events or statistics, and do not predict specific price levels.\n' +
    style
  );
};

// --- Output checks ---

export const toPlainText = (raw: string) => {
  let text = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // [text](url) -> text
    .replace(/^\s{0,3}(#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s?)/gm, '') // headings, list markers, quotes
    .replace(/(\*\*|__|\*|_|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (text.length > MAX_LENGTH) {
    const cut = text.slice(0, MAX_LENGTH);
    const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    text = lastStop > 0 ? cut.slice(0, lastStop + 1) : `${cut.trimEnd()}…`;
  }
  return text;
};

// Finds money amounts ($, thousands separators, k/m/b suffix or any number >= 100) and
// percentages (% or "percent") in the text and returns those that don't match the market data
// we supplied, i.e. figures the model made up. Strict on purpose: the prompt forbids any other
// figures, and a rejected answer falls back to the static tip.
export const findUnsupportedFigures = (text: string, market: MarketQuote[] | null): string[] => {
  const prices = (market ?? []).map((q) => q.price);
  const changes = (market ?? []).flatMap((q) => (q.change24h === null ? [] : [Math.abs(q.change24h)]));
  const multiplier: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 };

  const unsupported: string[] = [];
  const pattern = /(\$\s?)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(\s?[kmb]\b)?(\s?%|\s?percent\b)?/gi;
  for (const match of text.matchAll(pattern)) {
    const [figure, dollar, whole, fraction = '', suffix, percent] = match;
    const value = Number(whole.replace(/,/g, '') + fraction);

    if (percent) {
      const ok = changes.some((c) => Math.abs(value - c) <= 0.15 || (fraction === '' && value === Math.round(c)));
      if (!ok) unsupported.push(figure.trim());
    } else if (dollar || whole.includes(',') || suffix || value >= 100) {
      const amount = value * (suffix ? multiplier[suffix.trim().toLowerCase()] : 1);
      const ok = prices.some((p) => Math.abs(amount - p) <= p * 0.01);
      if (!ok) unsupported.push(figure.trim());
    }
    // Plain small numbers ("3 sentences", "24 hours") are not market facts.
  }
  return unsupported;
};

// --- Main ---

// `coins` must be normalized (see preferences.ts). `market` is null when live prices are unavailable.
export const getAiInsight = async (
  coins: string[],
  investorType: string,
  market: MarketQuote[] | null
): Promise<AiInsight> => {
  const grounded = market !== null && market.length > 0;
  const key = `ai:${investorType}:${coins.join(',')}:${grounded ? 'live' : 'nodata'}`;

  try {
    return await cached(key, grounded ? GROUNDED_TTL : UNGROUNDED_TTL, async () => {
      consumeQuota('openrouter');
      const { data } = await axios.post(
        'https://openrouter.ai/api/v1/chat/completions',
        {
          models: MODELS,
          messages: [{ role: 'user', content: buildPrompt(coins, investorType, grounded ? market : null) }],
          max_tokens: 250,
          reasoning: { enabled: false },
        },
        {
          headers: {
            Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
            'Content-Type': 'application/json',
          },
          timeout: 15000,
        }
      );

      // Throw instead of returning the fallback so a bad answer is never cached
      const content: string | undefined = data.choices?.[0]?.message?.content;
      const text = content ? toPlainText(content) : '';
      if (!text) throw new Error('Empty AI response');

      const unsupported = findUnsupportedFigures(text, grounded ? market : null);
      if (unsupported.length > 0) {
        console.warn(`Rejected AI insight from ${data.model}: unsupported figures ${unsupported.join(', ')}`);
        throw new Error('AI response contained figures not in the market data');
      }

      return { text, generatedAt: new Date().toISOString(), model: data.model ?? null, grounded, isFallback: false };
    });
  } catch {
    return { text: getFallbackInsight(investorType), generatedAt: null, model: null, grounded: false, isFallback: true };
  }
};

const getFallbackInsight = (investorType: string) => {
  const insights: Record<string, string> = {
    HODLer: 'Market volatility is normal — HODLers who stayed the course historically outperform short-term traders. Focus on your long-term thesis and avoid checking prices daily.',
    'Day Trader': 'Watch key support and resistance levels closely today. Volume confirmation is essential before entering any position in this market environment.',
    'NFT Collector': 'Blue-chip NFT collections are showing resilience even in bear markets. Focus on projects with strong communities and utility over pure speculation.',
    'DeFi Explorer': 'DeFi TVL is recovering — look for protocols offering sustainable yields rather than inflated APRs that tend to collapse quickly.',
  };
  return insights[investorType] || 'Stay informed, diversify your portfolio, and never invest more than you can afford to lose.';
};
