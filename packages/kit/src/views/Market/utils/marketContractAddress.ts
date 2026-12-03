export function getCopyableMarketTokenAddress({
  address,
  isNative,
}: {
  address?: string;
  isNative?: boolean;
}) {
  return isNative ? '' : (address ?? '');
}
