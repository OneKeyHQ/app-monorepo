import { z } from 'zod';

import { OneKeyLocalError } from '../../src/errors';

import type { IBorrowRewards } from '../staking';

const text = z.object({ text: z.string(), color: z.string().optional() });
const claim = z.object({
  type: z.literal('claim'),
  disabled: z.boolean(),
  text,
});
const item = z.object({
  id: z.string().min(1),
  fiatValue: z
    .string()
    .regex(/^\d+(?:\.\d+)?$/)
    .optional(),
  title: text,
  description: text.optional(),
  token: z.object({
    networkId: z.string(),
    address: z.string(),
    name: z.string(),
    symbol: z.string().min(1),
    decimals: z.number().int(),
    logoURI: z.string(),
  }),
  button: claim.optional(),
});
const external = item.extend({
  description: text,
  button: z.object({
    type: z.literal('link'),
    disabled: z.boolean().optional(),
    text: text.optional(),
    data: z.object({ link: z.string().url().startsWith('https://') }),
  }),
});
const rewards: z.ZodType<IBorrowRewards> = z.object({
  title: text,
  description: text,
  button: z.object({
    type: z.literal('rewardsDetails'),
    disabled: z.boolean(),
    text,
    data: z.object({
      rewardsDetail: z.object({
        claimable: z
          .array(z.object({ title: text.optional(), items: z.array(item) }))
          .nullish(),
        unclaimable: z
          .array(z.object({ title: text, items: z.array(external) }))
          .nullish(),
        button: claim.optional(),
      }),
    }),
  }),
});
const source = z.object({
  networkId: z.string().min(1),
  provider: z.string().min(1),
  accountAddress: z.string().min(1),
  marketAddresses: z.array(z.string().min(1)).min(1),
});
const batch = z.object({
  items: z.array(source.extend({ rewards })),
  errors: z.array(
    source.extend({
      code: z.literal(70_018),
      part: z.literal('season5').optional(),
    }),
  ),
});

export type IBorrowRewardsBatch = z.infer<typeof batch>;

export function parseBorrowRewardsBatch(raw: unknown): IBorrowRewardsBatch {
  const parsed = batch.safeParse(raw);
  if (!parsed.success)
    throw new OneKeyLocalError('Invalid Borrow rewards batch');
  return parsed.data;
}
