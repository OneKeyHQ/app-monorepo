import { useEffect } from 'react';

import BigNumber from 'bignumber.js';

import {
  Badge,
  NumberSizeableText,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IBadgeType, ISizableTextProps } from '@onekeyhq/components';
import { NetworkAvatar } from '@onekeyhq/kit/src/components/NetworkAvatar';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

import { useIsConfirmWide } from '../ConfirmSheet/ConfirmModalSize';

import type { ISignatureConfirmPageTag } from '../../pageModel/signatureConfirmPageModel';

const ADDRESS_LINE_MAX = 22;
// In a window already open, the value column holds 48 characters: an address reads on one line, and only a longer one
// (a taproot address) breaks, into even lines.
const ADDRESS_LINE_MAX_WIDE = 48;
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
  const isWide = useIsConfirmWide();
  const lineMax = isWide ? ADDRESS_LINE_MAX_WIDE : ADDRESS_LINE_MAX;
  const head = address.startsWith('0x') ? 8 : 6;
  const tailStart = Math.max(head, address.length - ADDRESS_TAIL);
  const lineSize = Math.ceil(
    address.length / Math.ceil(address.length / lineMax),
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
    <YStack
      alignItems={align === 'right' && !isWide ? 'flex-end' : 'flex-start'}
    >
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

// The names the page last showed. A page that takes over (the read request after its preview) shows them at once rather
// than emptying its rows while it reads them again.
const shownNames = new Map<string, string>();

function useShownName(key: string, name: string | undefined) {
  useEffect(() => {
    if (name) {
      shownNames.set(key, name);
    }
  }, [key, name]);
  return name || shownNames.get(key);
}

// An amount of the network's own coin, given in its smallest unit (what a multisig sends, T5.12).
export function NativeAmountValue({
  networkId,
  value,
}: {
  networkId: string;
  value: string;
}) {
  const { network } = useAccountData({ networkId });
  if (!network) {
    return null;
  }
  return (
    <NumberSizeableText
      size="$bodyMd"
      formatter="balance"
      formatterOptions={{ tokenSymbol: network.symbol, keepLeadingZero: true }}
    >
      {new BigNumber(value).shiftedBy(-network.decimals).toFixed()}
    </NumberSizeableText>
  );
}

export function NetworkValue({ networkId }: { networkId: string }) {
  const { network } = useAccountData({ networkId });
  // A built-in network's name is known before the network is read.
  const name =
    useShownName(`network:${networkId}`, network?.name) ??
    networkUtils.getLocalNetworkInfo(networkId)?.name;
  return (
    <XStack gap="$2" alignItems="center">
      <NetworkAvatar size="$5" networkId={networkId} />
      <SizableText size="$bodyMd">{name}</SizableText>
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
  const isWide = useIsConfirmWide();
  const { account, wallet } = useAccountData({
    accountId,
    networkId,
    walletId: accountUtils.getWalletIdFromAccountId({ accountId }),
  });
  const name = useShownName(
    `account:${accountId}`,
    [wallet?.name, account?.name].filter(Boolean).join(' / '),
  );
  return (
    <SizableText size="$bodyMd" textAlign={isWide ? 'left' : 'right'}>
      {name}
    </SizableText>
  );
}

const TAG_BADGE: Record<ISignatureConfirmPageTag['tone'], IBadgeType> = {
  risk: 'critical',
  caution: 'warning',
  neutral: 'default',
};

// An address's tags, under it.
export function SignatureConfirmTags({
  tags,
  align = 'flex-end',
}: {
  tags: ISignatureConfirmPageTag[];
  align?: 'flex-start' | 'flex-end';
}) {
  const isWide = useIsConfirmWide();
  if (!tags.length) {
    return null;
  }
  return (
    <XStack
      gap="$1"
      flexWrap="wrap"
      justifyContent={isWide ? 'flex-start' : align}
    >
      {tags.map((tag) => (
        <Badge key={tag.text} badgeType={TAG_BADGE[tag.tone]}>
          {tag.text}
        </Badge>
      ))}
    </XStack>
  );
}
