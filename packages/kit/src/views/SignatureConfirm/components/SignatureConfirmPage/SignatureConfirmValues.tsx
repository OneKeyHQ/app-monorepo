import { createContext, useContext, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Badge,
  Icon,
  NumberSizeableText,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IBadgeType, ISizableTextProps } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { NetworkAvatar } from '@onekeyhq/kit/src/components/NetworkAvatar';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { isLightningAddress } from '@onekeyhq/shared/src/utils/lnUrlUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EHostSecurityLevel } from '@onekeyhq/shared/types/discovery';
import type { ITransactionSecurityCheckResult } from '@onekeyhq/shared/types/transactionSecurity';

import { isSameAddress } from '../../pageModel/signatureConfirmPageModel';
import {
  useConfirmValueSize,
  useIsConfirmWide,
} from '../ConfirmSheet/ConfirmModalSize';

import {
  SignatureConfirmValueText,
  useSignatureConfirmValueAlign,
} from './SignatureConfirmRow';

import type { ISignatureConfirmPageTag } from '../../pageModel/signatureConfirmPageModel';

const ADDRESS_LINE_MAX = 22;
// In the desktop modal, a row has room for 48 characters: an address reads on one line, and only a longer one (a
// taproot address) breaks, into even lines.
const ADDRESS_LINE_MAX_WIDE = 48;
export const ADDRESS_TAIL = 6;

// The ends of an address people compare, which the page marks: past an 0x, six characters each.
export function getAddressHead(address: string) {
  return address.startsWith('0x') ? 8 : 6;
}

// An address cut to the ends the page marks in it, so a short mention reads against its full row at a glance.
export function shortenComparedAddress(address: string) {
  const head = getAddressHead(address);
  if (address.length <= head + ADDRESS_TAIL + 1) {
    return address;
  }
  return `${address.slice(0, head)}…${address.slice(-ADDRESS_TAIL)}`;
}

// A Lightning invoice runs to hundreds of characters that no one reads one by one, far more than a row or the panel
// an address opens large in has room for. Its row shows its two ends, as many as the page showed before the redesign,
// and is copied whole. Anything shorter, and a Lightning address of any length, reads as every address does.
const INVOICE_HEAD = 44;
const INVOICE_TAIL = 33;
const INVOICE_ELLIPSIS = '...';

export function shortenLightningInvoice({
  address,
  networkId,
}: {
  address: string;
  networkId: string;
}) {
  if (
    !networkUtils.isLightningNetworkByNetworkId(networkId) ||
    address.length <= INVOICE_HEAD + INVOICE_TAIL + INVOICE_ELLIPSIS.length ||
    isLightningAddress(address)
  ) {
    return undefined;
  }
  return accountUtils.shortenAddress({
    address,
    leadingLength: INVOICE_HEAD,
    trailingLength: INVOICE_TAIL,
  });
}

// The addresses Prime's check warns about. Its findings stand in the card at the page's foot, so a row with one of these
// addresses learns of it here.
const WarnedAddressesContext = createContext<string[] | undefined>(undefined);

export function WarnedAddressesProvider({
  result,
  children,
}: {
  result: ITransactionSecurityCheckResult | undefined;
  children?: ReactNode;
}) {
  const features = result?.detail.features;
  const addresses = useMemo(
    () =>
      features?.flatMap(({ level, address }) =>
        address &&
        (level === EHostSecurityLevel.High ||
          level === EHostSecurityLevel.Medium)
          ? [address]
          : [],
      ),
    [features],
  );
  return (
    <WarnedAddressesContext.Provider value={addresses}>
      {children}
    </WarnedAddressesContext.Provider>
  );
}

// Whether an address has a warning: one its caller knows of (a risk tag, the finding it is shown in) or one of Prime's.
export function useIsFlaggedAddress(address: string, isFlagged?: boolean) {
  const warned = useContext(WarnedAddressesContext);
  return Boolean(
    isFlagged || warned?.some((item) => isSameAddress(item, address)),
  );
}

// Every address reads one way: the ends people compare in green, as the Receive page writes one (OK-69803), and the
// middle subdued. Long addresses break into even lines of at most 22 characters. A row's address lines up as its value
// does.
export function AddressText({
  address,
  size = '$bodyMd',
  align,
  isFlagged: isFlaggedByCaller,
}: {
  address: string;
  size?: ISizableTextProps['size'];
  align?: 'left' | 'right';
  // The address has a warning (a risk tag, a security check's finding). Its ends stay plain: green beside the warning
  // would read as cleared.
  isFlagged?: boolean;
}) {
  const isWide = useIsConfirmWide();
  const valueAlign = useSignatureConfirmValueAlign();
  const isFlagged = useIsFlaggedAddress(address, isFlaggedByCaller);
  const isLeft = (align ?? valueAlign.text) === 'left';
  const lineMax = isWide ? ADDRESS_LINE_MAX_WIDE : ADDRESS_LINE_MAX;
  const head = getAddressHead(address);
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
    <YStack alignItems={isLeft ? 'flex-start' : 'flex-end'}>
      {lines.map(([lead, middle, trail], index) => (
        <SizableText
          key={index}
          size={size}
          fontFamily="$monoRegular"
          color={isFlagged ? '$text' : '$textInteractive'}
          // In the desktop modal a line too long for its room (a recipient's, beside what it gets) breaks into even
          // lines instead of running past it.
          style={
            isWide ? { wordBreak: 'break-all', textWrap: 'balance' } : undefined
          }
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
  const valueSize = useConfirmValueSize();
  if (!network) {
    return null;
  }
  const amount = new BigNumber(value);
  // A value that isn't a number is shown as it was written, never left out.
  if (!amount.isFinite()) {
    return (
      <SignatureConfirmValueText>{`${value} ${network.symbol}`}</SignatureConfirmValueText>
    );
  }
  // One that is reads as a balance does, as the page's leading amount does.
  return (
    <NumberSizeableText
      size={valueSize}
      formatter="balance"
      formatterOptions={{ tokenSymbol: network.symbol, keepLeadingZero: true }}
    >
      {amount.shiftedBy(-network.decimals).toFixed()}
    </NumberSizeableText>
  );
}

function useNetworkName(networkId: string) {
  const { network } = useAccountData({ networkId });
  // A built-in network's name is known before the network is read.
  return (
    useShownName(`network:${networkId}`, network?.name) ??
    networkUtils.getLocalNetworkInfo(networkId)?.name
  );
}

export function NetworkValue({ networkId }: { networkId: string }) {
  const name = useNetworkName(networkId);
  return (
    <XStack gap="$2" alignItems="center">
      <NetworkAvatar size="$5" networkId={networkId} />
      <SignatureConfirmValueText>{name}</SignatureConfirmValueText>
    </XStack>
  );
}

// A bridge's two networks, the one it is signed on and the one it is received on: their marks with an arrow between
// them. A screen reader gets the two names, read as one value.
export function NetworkRouteValue({
  fromNetworkId,
  toNetworkId,
}: {
  fromNetworkId: string;
  toNetworkId: string;
}) {
  const intl = useIntl();
  const fromName = useNetworkName(fromNetworkId);
  const toName = useNetworkName(toNetworkId);
  const label = `${intl.formatMessage({ id: ETranslations.global_from })} ${fromName ?? ''}, ${intl.formatMessage({ id: ETranslations.global_to })} ${toName ?? ''}`;
  return (
    <XStack
      gap="$1.5"
      alignItems="center"
      role="img"
      aria-label={label}
      testID="signature-confirm-network-route"
      {...(platformEnv.isNative ? { accessible: true } : null)}
    >
      <NetworkAvatar size="$5" networkId={fromNetworkId} />
      <Icon name="ArrowRightOutline" size="$4" color="$iconSubdued" />
      <NetworkAvatar size="$5" networkId={toNetworkId} />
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
  const name = useShownName(
    `account:${accountId}`,
    [wallet?.name, account?.name].filter(Boolean).join(' / '),
  );
  const valueAlign = useSignatureConfirmValueAlign();
  return (
    <SignatureConfirmValueText textAlign={valueAlign.text}>
      {name}
    </SignatureConfirmValueText>
  );
}

const TAG_BADGE: Record<ISignatureConfirmPageTag['tone'], IBadgeType> = {
  risk: 'critical',
  caution: 'warning',
  neutral: 'default',
};
// A tag's mark in its words' color, as tall as their line.
const TAG_ICON_COLOR = {
  risk: '$iconCritical',
  caution: '$iconCaution',
  neutral: '$iconSubdued',
} as const;

// What the wallet itself knows an address by: its name in the address book, or the wallet account it belongs to. Read
// from the device only, as today's page reads it.
function useAddressLocalNames(local?: {
  accountId: string;
  networkId: string;
  address: string;
}) {
  const { accountId, networkId, address } = local ?? {};
  const { result } = usePromiseResult(async () => {
    if (!networkId || !address) {
      return undefined;
    }
    const info = await backgroundApiProxy.serviceAccountProfile.queryAddress({
      accountId,
      networkId,
      address,
      enableAddressBook: true,
      enableWalletName: true,
      skipValidateAddress: true,
    });
    return {
      accountId,
      networkId,
      address,
      walletAccountName: info.walletAccountName,
      addressBookName: info.addressBookName,
    };
  }, [accountId, address, networkId]);
  // The names read for another address, network or account (the next request in a row) aren't this one's: a contact
  // goes by the network and the address, and of several wallet accounts holding an address the request's own is named.
  if (
    !result ||
    result.address !== address ||
    result.networkId !== networkId ||
    result.accountId !== accountId
  ) {
    return [];
  }
  return [result.walletAccountName, result.addressBookName].filter(
    (name): name is string => Boolean(name),
  );
}

// An address's tags, under it: the names the wallet knows it by first (a contact, one of the wallet's own accounts),
// then what the server says of it.
export function SignatureConfirmTags({
  tags,
  align,
  local,
}: {
  tags: ISignatureConfirmPageTag[];
  align?: 'flex-start' | 'flex-end';
  // The address the tags are about, to name it from the address book and the wallet's accounts.
  local?: { accountId: string; networkId: string; address: string };
}) {
  const valueAlign = useSignatureConfirmValueAlign();
  const localNames = useAddressLocalNames(local);
  if (!tags.length && !localNames.length) {
    return null;
  }
  return (
    <XStack gap="$1" flexWrap="wrap" justifyContent={align ?? valueAlign.items}>
      {localNames.map((name) => (
        <Badge key={`local:${name}`} badgeType="default">
          {name}
        </Badge>
      ))}
      {tags.map((tag) => (
        <Badge key={tag.text} badgeType={TAG_BADGE[tag.tone]}>
          {tag.icon ? (
            <XStack gap="$1" alignItems="center" minWidth={0}>
              <Icon
                name={tag.icon}
                size="$4"
                color={TAG_ICON_COLOR[tag.tone]}
                flexShrink={0}
              />
              <Badge.Text flexShrink={1}>{tag.text}</Badge.Text>
            </XStack>
          ) : (
            tag.text
          )}
        </Badge>
      ))}
    </XStack>
  );
}
