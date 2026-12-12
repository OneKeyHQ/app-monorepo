import { Toast } from '@onekeyhq/components';

import type { IRenaissCard, buyback } from './renaissCheckout';

export async function sellWithToast(
  api: ReturnType<typeof buyback>,
  card: Pick<IRenaissCard, 'tokenId' | 'settlementId'>,
  amount?: string,
) {
  let loading: ReturnType<typeof Toast.loading>;
  let paid: string;
  try {
    paid = await api.sell(card, amount, () => {
      loading = Toast.loading({ title: '回购中…', duration: Infinity });
    });
  } catch (error) {
    loading?.close();
    throw error;
  }
  const result = { title: '回购成功' };
  if (!loading?.settle('success', result, { showAtFront: true })) {
    Toast.success(result);
  }
  return paid;
}
