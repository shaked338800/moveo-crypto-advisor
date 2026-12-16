import { z } from 'zod';
import { SUPPORTED_COINS, INVESTOR_TYPES, CONTENT_TYPES, toCanonical, normalizeList } from '../preferences';

// Accepts any casing/whitespace of an allowed value and outputs its canonical spelling
const allowlisted = <T extends string>(allowed: readonly T[], label: string) =>
  z.string().max(50).transform((value, ctx) => {
    const canonical = toCanonical(allowed, value);
    if (!canonical) {
      ctx.addIssue({ code: 'custom', message: `Unsupported ${label}: ${value}` });
      return z.NEVER;
    }
    return canonical;
  });

export const preferencesSchema = z.object({
  coins: z
    .array(allowlisted(SUPPORTED_COINS, 'coin'))
    .min(1, 'Select at least one coin')
    .max(20)
    .transform((coins) => normalizeList(SUPPORTED_COINS, coins)),
  investorType: allowlisted(INVESTOR_TYPES, 'investor type'),
  contentTypes: z
    .array(allowlisted(CONTENT_TYPES, 'content type'))
    .min(1, 'Select at least one content type')
    .max(20)
    .transform((types) => normalizeList(CONTENT_TYPES, types)),
});
