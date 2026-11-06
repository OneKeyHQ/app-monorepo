import { SizableText, XStack, YStack } from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import { NetworkAvatar } from '@onekeyhq/kit/src/components/NetworkAvatar';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

const ADDRESS_LINE_MAX = 22;
const ADDRESS_TAIL = 6;

// Every address reads one way: the ends people compare in $text, the middle subdued, and no color that could read as
// "verified". Long addresses break into even lines of at most 22 characters.
export function AddressText({
  address,
  size = '$bodyMd',
  align = 'right',
}: {
  address: string;
  size?: ISizableTextProps['size'];
  align?: 'left' | 'right';
}) {
  const head = address.startsWith('0x') ? 8 : 6;
  const tailStart = Math.max(head, address.length - ADDRESS_TAIL);
  const lineSize = Math.ceil(
    address.length / Math.ceil(address.length / ADDRESS_LINE_MAX),
  );
  const lines: string[][] = [];
  for (let start = 0; start < address.length; start += lineSize) {
    const end = Math.min(start + lineSize, address.length);
    lines.push([
      address.slice(start, Math.min(end, head)),
      address.slice(Math.max(start, head), Math.min(end, tailStart)),
      address.slice(Math.max(start, tailStart), end),
    ]);
  }
  return (
    <YStack alignItems={align === 'right' ? 'flex-end' : 'flex-start'}>
      {lines.map(([lead, middle, trail], index) => (
        <SizableText
          key={index}
          size={size}
          fontFamily="$monoRegular"
          color="$text"
        >
          {lead}
          {middle ? (
            <SizableText
              size={size}
              fontFamily="$monoRegular"
              color="$textSubdued"
            >
              {middle}
            </SizableText>
          ) : null}
          {trail}
        </SizableText>
      ))}
    </YStack>
  );
}

export function NetworkValue({ networkId }: { networkId: string }) {
  const { network } = useAccountData({ networkId });
  return (
    <XStack gap="$2" alignItems="center">
      <NetworkAvatar size="$5" networkId={networkId} />
      <SizableText size="$bodyMd">{network?.name}</SizableText>
    </XStack>
  );
}

export function FromValue({
  accountId,
  networkId,
}: {
  accountId: string;
  networkId: string;
}) {
  const { account, wallet } = useAccountData({
    accountId,
    networkId,
    walletId: accountUtils.getWalletIdFromAccountId({ accountId }),
  });
  return (
    <SizableText size="$bodyMd" textAlign="right">
      {[wallet?.name, account?.name].filter(Boolean).join(' / ')}
    </SizableText>
  );
}
