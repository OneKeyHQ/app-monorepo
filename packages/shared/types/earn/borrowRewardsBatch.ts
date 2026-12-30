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
function filterValidElements<TOutput, TInput>(
  schema: z.ZodType<TOutput, z.ZodTypeDef, TInput>,
) {
  return z.array(z.unknown()).transform((entries): TOutput[] =>
    entries.flatMap((entry): TOutput[] => {
      const parsed = schema.safeParse(entry);
      return parsed.success ? [parsed.data] : [];
    }),
  );
}

const linkButton = z.object({
  type: z.literal('link'),
  disabled: z.boolean().optional(),
  text: text.optional(),
  data: z.object({ link: z.string().url().startsWith('https://') }),
});
const unclaimableItem = item.extend({
  button: linkButton.optional(),
});
const rewards: z.ZodType<IBorrowRewards, z.ZodTypeDef, unknown> = z.object({
  title: text,
  description: text,
  button: z.object({
    type: z.literal('rewardsDetails'),
    disabled: z.boolean(),
    text,
    data: z.object({
      rewardsDetail: z.object({
        claimable: filterValidElements(
          z.object({
            title: text.optional(),
            items: filterValidElements(item),
          }),
        ).nullish(),
        unclaimable: filterValidElements(
          z.object({
            title: text.optional(),
            items: filterValidElements(unclaimableItem),
          }),
        ).nullish(),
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
  items: filterValidElements(source.extend({ rewards })),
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
