import BigNumber from 'bignumber.js';

export function formatUsdtAmount(
  wei: BigNumber.Value,
  { grouped = false }: { grouped?: boolean } = {},
) {
  const amount = new BigNumber(wei).shiftedBy(-18);
  return grouped ? amount.toFormat() : amount.toFixed();
}
