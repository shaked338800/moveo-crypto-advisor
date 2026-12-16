import { z } from 'zod';

export const preferencesSchema = z.object({
  coins: z.array(z.string().max(30)).min(1, 'Select at least one coin').max(10),
  investorType: z.enum(['HODLer', 'Day Trader', 'NFT Collector', 'DeFi Explorer'], {
    error: 'Invalid investor type',
  }),
  contentTypes: z.array(z.string().max(30)).min(1, 'Select at least one content type').max(10),
});
