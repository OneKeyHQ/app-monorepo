import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  ActionList,
  Badge,
  HeightTransition,
  Icon,
  SizableText,
  Skeleton,
  Spinner,
  Stack,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import type {
  IActionListItemProps,
  ISizableTextProps,
} from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import { fs } from '@onekeyhq/components/src/utils/scale';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import {
  HERO_AMOUNT_LAST_STEP,
  HERO_AMOUNT_STEPS,
  readHeroAmountHeight,
} from '@onekeyhq/kit/src/views/SignatureConfirm/components/SignatureConfirmComponents/heroAmountFit';
import {
  SIGNATURE_CONFIRM_TRIGGER_KEYS,
  SignatureConfirmMoreToggle,
  SignatureConfirmRow,
} from '@onekeyhq/kit/src/views/SignatureConfirm/components/SignatureConfirmPage/SignatureConfirmRow';
import {
  AddressText,
  FromValue,
  NetworkValue,
} from '@onekeyhq/kit/src/views/SignatureConfirm/components/SignatureConfirmPage/SignatureConfirmValues';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EDecodedTxDirection } from '@onekeyhq/shared/types/tx';

// The hash shows its first 10 and last 8 characters; the menu copies it whole.
const HASH_SHOWN_MAX = 20;
// A long unbroken value (a Lightning preimage) is cut into even lines of up to 22 characters, as an address is.
const LONG_LINE_MAX = 22;

function LongValueText({ value }: { value: string }) {
  const lineSize = Math.ceil(
    value.length / Math.ceil(value.length / LONG_LINE_MAX),
  );
  const lines: string[] = [];
  for (let start = 0; start < value.length; start += lineSize) {
    lines.push(value.slice(start, start + lineSize));
  }
  return (
    <YStack alignItems="flex-end">
      {lines.map((line, index) => (
        <SizableText key={index} size="$bodyMd" fontFamily="$monoRegular">
          {line}
        </SizableText>
      ))}
    </YStack>
  );
}

// One line of what moved: an amount (an NFT's name in place of a symbol) with its fiat value under it, an approval in
// words, or the "+N assets" that stand for the rest.
export type IHistoryDetailsHeroRow =
  | {
      kind: 'transfer';
      icon: string;
      isNFT?: boolean;
      symbol: string;
      amount: string;
      direction?: EDecodedTxDirection;
      fiatValue?: string;
    }
  | { kind: 'approval'; icon: string; text: string }
  | { kind: 'overflow'; text: string; isNFT?: boolean };

export type IHistoryDetailsHero = { rows: IHistoryDetailsHeroRow[] };

export type IHistoryDetailsStatus = {
  label: string;
  color: ISizableTextProps['color'];
  isConfirming: boolean;
  subtitle?: string;
  badge?: string;
};

// A row naming one side of a transaction when there are several: an address, which a tap offers to copy (and to see
// in the explorer when this network's explorer knows it), or a name such as a privacy chain's pool, with nothing to copy.
export type IHistoryDetailsEndpoint = {
  label: string;
  testID?: string;
  description?: ReactNode;
} & ({ address: string; hasExplorer?: boolean } | { text: string });

// What a row's menu copies and where its explorer link goes.
type IRowMenu = {
  label: string;
  copyText: string;
  copyLabel: string;
  onOpenExplorer?: () => void;
};

// A row whose value is an address, a hash or a chain's detail (a tag, a preimage): a tap opens a menu to copy it, or see it
// in the explorer (S8.1). Its label and value name it for a screen reader; Tab reaches it, Enter or Space opens it.
function MenuRow({
  menu,
  alignTop,
  children,
}: {
  menu: IRowMenu;
  alignTop?: boolean;
  children: ReactNode;
}) {
  const intl = useIntl();
  const { copyText } = useClipboard();
  const items: IActionListItemProps[] = [
    {
      label: menu.copyLabel,
      icon: 'Copy3Outline',
      onPress: () => copyText(menu.copyText),
    },
  ];
  if (menu.onOpenExplorer) {
    items.push({
      label: intl.formatMessage({
        id: ETranslations.global_view_in_blockchain_explorer,
      }),
      icon: 'OpenOutline',
      onPress: menu.onOpenExplorer,
    });
  }
  return (
    <ActionList
      title={menu.label}
      items={items}
      renderTrigger={
        // eslint-disable-next-line props-checker/validator -- ActionList injects the trigger handlers.
        <YStack
          role="button"
          mx="$-3"
          px="$3"
          borderRadius="$2"
          borderCurve="continuous"
          cursor="pointer"
          hoverStyle={{ bg: '$bgHover' }}
          pressStyle={{ bg: '$bgActive' }}
          focusVisibleStyle={{
            outlineWidth: 2,
            outlineOffset: -2,
            outlineStyle: 'solid',
            outlineColor: '$focusRing',
          }}
          {...SIGNATURE_CONFIRM_TRIGGER_KEYS}
        >
          <SignatureConfirmRow label={menu.label} alignTop={alignTop}>
            {children}
          </SignatureConfirmRow>
        </YStack>
      }
    />
  );
}

function EndpointRow({
  endpoint,
  onOpenAddressExplorer,
}: {
  endpoint: IHistoryDetailsEndpoint;
  onOpenAddressExplorer?: (address: string) => void;
}) {
  const intl = useIntl();
  if ('text' in endpoint) {
    return (
      <YStack testID={endpoint.testID}>
        <SignatureConfirmRow label={endpoint.label} alignTop>
          <SizableText size="$bodyMd" textAlign="right">
            {endpoint.text}
          </SizableText>
          {endpoint.description}
        </SignatureConfirmRow>
      </YStack>
    );
  }
  const { address } = endpoint;
  return (
    <YStack testID={endpoint.testID}>
      <MenuRow
        alignTop
        menu={{
          label: endpoint.label,
          copyText: address,
          copyLabel: intl.formatMessage({
            id: ETranslations.global_copy_address,
          }),
          onOpenExplorer:
            endpoint.hasExplorer && onOpenAddressExplorer
              ? () => onOpenAddressExplorer(address)
              : undefined,
        }}
      >
        <AddressText address={address} />
        {endpoint.description}
      </MenuRow>
    </YStack>
  );
}

function HistoryHeroRow({
  row,
  isSingle,
  step,
  onWrap,
  networkId,
  networkIcon,
  isAllNetworks,
  currencySymbol,
}: {
  row: IHistoryDetailsHeroRow;
  isSingle: boolean;
  step: number;
  onWrap: (step: number) => void;
  networkId: string;
  networkIcon?: string;
  isAllNetworks?: boolean;
  currencySymbol: string;
}) {
  const heroStep = HERO_AMOUNT_STEPS[isSingle ? 'single' : 'several'][step];
  // A lone approval reads as words a size down, so it usually fits one line on a phone; it isn't stepped.
  const isFitted =
    row.kind !== 'overflow' && !(isSingle && row.kind === 'approval');
  const amountRef = useRef<TamaguiElement>(null);
  const fitToHeight = useCallback(
    (height: number) => {
      if (
        isFitted &&
        step < HERO_AMOUNT_LAST_STEP &&
        height > fs(heroStep.lineHeight) * 1.5
      ) {
        onWrap(step);
      }
    },
    [heroStep.lineHeight, isFitted, onWrap, step],
  );
  const rowText =
    row.kind === 'transfer' ? `${row.amount} ${row.symbol}` : row.text;
  useLayoutEffect(() => {
    readHeroAmountHeight(amountRef.current, fitToHeight);
  }, [fitToHeight, rowText]);

  if (row.kind === 'overflow') {
    // The chip takes the corner of what it stands for: NFT images are rounded squares, tokens circles.
    return (
      <XStack gap="$3" alignItems="center">
        <Stack
          w="$10"
          h="$10"
          borderRadius={row.isNFT ? '$2' : '$full'}
          bg="$bgStrong"
          justifyContent="center"
          alignItems="center"
        >
          <Icon name="DotHorOutline" size="$6" color="$iconSubdued" />
        </Stack>
        <SizableText size="$bodyLgMedium" color="$textSubdued">
          {row.text}
        </SizableText>
      </XStack>
    );
  }
  const isIn =
    row.kind === 'transfer' && row.direction === EDecodedTxDirection.IN;
  let tokenSize = heroStep.tokenSize;
  if (isSingle && row.kind === 'approval') {
    tokenSize = 'xl';
  }
  return (
    <XStack gap="$3" alignItems="center">
      <Token
        size={tokenSize}
        isNFT={row.kind === 'transfer' ? row.isNFT : undefined}
        tokenImageUri={row.icon}
        networkImageUri={isAllNetworks ? networkIcon : undefined}
        showNetworkIcon={isAllNetworks}
        networkId={networkId}
      />
      <YStack flexShrink={1} minWidth={0}>
        {/* Text doesn't report its size, so the line sits in a view that does. */}
        <YStack
          ref={amountRef}
          onLayout={(event) => fitToHeight(event.nativeEvent.layout.height)}
        >
          {row.kind === 'approval' ? (
            <SizableText size={isSingle ? '$heading2xl' : heroStep.size}>
              {row.text}
            </SizableText>
          ) : (
            // The sign is the confirm page's hero sign: a true minus, not a hyphen.
            <SizableText
              size={heroStep.size}
              color={isIn ? '$textSuccess' : '$text'}
            >
              {isIn ? '+' : '−'}
              <NumberSizeableTextWrapper
                hideValue
                size={heroStep.size}
                color={isIn ? '$textSuccess' : '$text'}
                formatter="balance"
                formatterOptions={{ tokenSymbol: row.symbol }}
              >
                {row.amount}
              </NumberSizeableTextWrapper>
            </SizableText>
          )}
        </YStack>
        {row.kind === 'transfer' && row.fiatValue ? (
          <NumberSizeableTextWrapper
            hideValue
            size="$bodyMd"
            color="$textSubdued"
            formatter="value"
            formatterOptions={{ currency: currencySymbol }}
          >
            {row.fiatValue}
          </NumberSizeableTextWrapper>
        ) : null}
      </YStack>
    </XStack>
  );
}

// What moved, as the confirm page's result: all the amounts step down together until each fits one line (one amount
// 40, 32, 28; several 28, 24, 20; a Bitcoin amount often needs it), and history adds each one's fiat value under it.
function HistoryHero({
  hero,
  networkId,
  networkIcon,
  isAllNetworks,
  currencySymbol,
}: {
  hero: IHistoryDetailsHero;
  networkId: string;
  networkIcon?: string;
  isAllNetworks?: boolean;
  currencySymbol: string;
}) {
  const intl = useIntl();
  const [step, setStep] = useState(0);
  const onWrap = useCallback((wrappedAt: number) => {
    setStep((current) =>
      current === wrappedAt
        ? Math.min(current + 1, HERO_AMOUNT_LAST_STEP)
        : current,
    );
  }, []);
  const isSingle = hero.rows.length === 1;
  if (!hero.rows.length) {
    // Nothing it moved could be read, as on the confirm page (result card 4).
    return (
      <YStack pb="$4">
        <SizableText size="$heading2xl">
          {intl.formatMessage({
            id: ETranslations.tx_confirm_no_asset_changes__title,
          })}
        </SizableText>
      </YStack>
    );
  }
  return (
    <YStack gap="$3" pb="$4">
      {hero.rows.map((row, index) => (
        <HistoryHeroRow
          key={index}
          row={row}
          isSingle={isSingle}
          step={step}
          onWrap={onWrap}
          networkId={networkId}
          networkIcon={networkIcon}
          isAllNetworks={isAllNetworks}
          currencySymbol={currencySymbol}
        />
      ))}
    </YStack>
  );
}

// Opened from a notification: the account it was sent to.
function NotificationReceiverRow({
  accountId,
  networkId,
  onOpenExplorer,
}: {
  accountId: string;
  networkId: string;
  onOpenExplorer?: (address: string) => void;
}) {
  const intl = useIntl();
  const { account } = useAccountData({ networkId, accountId });
  const address =
    account?.addressDetail?.normalizedAddress || account?.address || '';
  if (!address) {
    return null;
  }
  return (
    <MenuRow
      alignTop
      menu={{
        label: intl.formatMessage({
          id: ETranslations.history_notification_receiver_label,
        }),
        copyText: address,
        copyLabel: intl.formatMessage({
          id: ETranslations.global_copy_address,
        }),
        onOpenExplorer: onOpenExplorer
          ? () => onOpenExplorer(address)
          : undefined,
      }}
    >
      <AddressText address={address} />
    </MenuRow>
  );
}

// The new history detail (S8.1): what moved, then its status, time, network, fee, the other side and the hash; the
// wallet's own account and the chain's numbers fold under Show more. Speed up and cancel are the page's footer.
export function HistoryDetailsLayout({
  accountId,
  networkId,
  networkIcon,
  isAllNetworks,
  currencySymbol,
  hero,
  status,
  time,
  feeRows,
  fee,
  counterparty,
  endpoints,
  detailRows,
  ownLabel,
  txid,
  notificationAccountId,
  onOpenAddressExplorer,
  onOpenTxExplorer,
  extra,
  moreRows,
}: {
  accountId: string;
  networkId: string;
  networkIcon?: string;
  isAllNetworks?: boolean;
  currencySymbol: string;
  hero: IHistoryDetailsHero;
  status: IHistoryDetailsStatus;
  time: string;
  // Rows that go with the fee, between the network and it: Tron's resources (7a).
  // A row with no value yet is still being read.
  feeRows?: { label: string; value?: string }[];
  fee: ReactNode;
  // The other side of the transaction: whom it was sent to or came from, or what an approval lets spend.
  counterparty?: { label: string; address: string; description?: ReactNode };
  // A chain's own rows, before the hash: a memo or tag, a Lightning payment's description and preimage (5d).
  detailRows?: { label: string; value: string; isLong?: boolean }[];
  // Several sides in place of the counterparty and the own row (a privacy chain's, an in-app swap's): the other side
  // among the rows, the wallet's own under Show more.
  endpoints?: {
    main: IHistoryDetailsEndpoint[];
    own: IHistoryDetailsEndpoint[];
  };
  // The wallet's own side, under Show more: From for what it sent, To for what it received.
  ownLabel: string;
  txid: string;
  notificationAccountId?: string;
  onOpenAddressExplorer?: (address: string) => void;
  onOpenTxExplorer?: () => void;
  // Blocks that follow the rows, such as the source of funds check.
  extra?: ReactNode;
  // A row that opens a page (Bitcoin's inputs and outputs) has no value and ends in ›.
  moreRows: { label: string; value?: string; onPress?: () => void }[];
}) {
  const intl = useIntl();
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const moreRef = useRef<TamaguiElement | null>(null);
  const hasMore = !endpoints || endpoints.own.length > 0 || moreRows.length > 0;
  useEffect(() => {
    const element = moreRef.current as unknown as HTMLElement | null;
    if (platformEnv.isNative || !element) {
      return;
    }
    if (isMoreOpen) {
      element.removeAttribute('inert');
    } else {
      element.setAttribute('inert', '');
    }
  }, [hasMore, isMoreOpen]);
  return (
    <YStack px="$5" pb="$5">
      <HistoryHero
        hero={hero}
        networkId={networkId}
        networkIcon={networkIcon}
        isAllNetworks={isAllNetworks}
        currencySymbol={currencySymbol}
      />
      <YStack
        borderTopWidth={StyleSheet.hairlineWidth}
        borderTopColor="$borderSubdued"
        pt="$1"
      >
        <SignatureConfirmRow
          label={intl.formatMessage({ id: ETranslations.global_status })}
          alignTop
        >
          <XStack alignItems="center" gap="$1.5">
            {status.isConfirming ? <Spinner size="small" /> : null}
            <SizableText size="$bodyMdMedium" color={status.color}>
              {status.label}
            </SizableText>
            {status.badge ? (
              <Badge badgeSize="sm" badgeType="info">
                {status.badge}
              </Badge>
            ) : null}
          </XStack>
          {status.subtitle ? (
            <SizableText size="$bodySm" color="$textSubdued" textAlign="right">
              {status.subtitle}
            </SizableText>
          ) : null}
        </SignatureConfirmRow>
        <SignatureConfirmRow
          label={intl.formatMessage({ id: ETranslations.global_time })}
        >
          <SizableText size="$bodyMd">{time}</SizableText>
        </SignatureConfirmRow>
        <SignatureConfirmRow
          label={intl.formatMessage({ id: ETranslations.global_network })}
        >
          <NetworkValue networkId={networkId} />
        </SignatureConfirmRow>
        {feeRows?.map((row) => (
          <SignatureConfirmRow key={row.label} label={row.label}>
            {row.value === undefined ? (
              <Skeleton width={120} height="$3" radius={8} />
            ) : (
              <SizableText size="$bodyMd">{row.value}</SizableText>
            )}
          </SignatureConfirmRow>
        ))}
        <SignatureConfirmRow
          label={intl.formatMessage({
            id: ETranslations.swap_history_detail_network_fee,
          })}
        >
          {fee}
        </SignatureConfirmRow>
        {endpoints?.main.map((endpoint, index) => (
          <EndpointRow
            key={`${endpoint.label}-${index}`}
            endpoint={endpoint}
            onOpenAddressExplorer={onOpenAddressExplorer}
          />
        ))}
        {!endpoints && counterparty ? (
          <MenuRow
            alignTop
            menu={{
              label: counterparty.label,
              copyText: counterparty.address,
              copyLabel: intl.formatMessage({
                id: ETranslations.global_copy_address,
              }),
              onOpenExplorer: onOpenAddressExplorer
                ? () => onOpenAddressExplorer(counterparty.address)
                : undefined,
            }}
          >
            <AddressText address={counterparty.address} />
            {counterparty.description}
          </MenuRow>
        ) : null}
        {notificationAccountId ? (
          <NotificationReceiverRow
            accountId={notificationAccountId}
            networkId={networkId}
            onOpenExplorer={onOpenAddressExplorer}
          />
        ) : null}
        {detailRows?.map((row) => (
          // Copied whole, as a hash is: a preimage cut into lines still copies in one piece.
          <MenuRow
            key={row.label}
            alignTop
            menu={{
              label: row.label,
              copyText: row.value,
              copyLabel: intl.formatMessage({ id: ETranslations.global_copy }),
            }}
          >
            {row.isLong ? (
              <LongValueText value={row.value} />
            ) : (
              <SizableText size="$bodyMd" textAlign="right">
                {row.value}
              </SizableText>
            )}
          </MenuRow>
        ))}
        <MenuRow
          menu={{
            label: intl.formatMessage({
              id: ETranslations.global_transaction_id,
            }),
            copyText: txid,
            copyLabel: intl.formatMessage({ id: ETranslations.global_copy }),
            onOpenExplorer: onOpenTxExplorer,
          }}
        >
          <SizableText size="$bodyMd" fontFamily="$monoRegular">
            {txid.length > HASH_SHOWN_MAX
              ? `${txid.slice(0, 10)}…${txid.slice(-8)}`
              : txid}
          </SizableText>
        </MenuRow>
      </YStack>
      {extra}
      {/* Nothing to fold (a Lightning payment names only its own side, among the rows): no Show more. */}
      {hasMore ? (
        <>
          <SignatureConfirmMoreToggle
            isOpen={isMoreOpen}
            onPress={() => setIsMoreOpen((open) => !open)}
          />
          <HeightTransition hide={!isMoreOpen}>
            {/* Folded away, its rows are neither read out nor reached with Tab. */}
            <YStack
              ref={moreRef}
              testID="history-details-more"
              aria-hidden={!isMoreOpen}
            >
              {endpoints ? (
                endpoints.own.map((endpoint, index) => (
                  <EndpointRow
                    key={`${endpoint.label}-${index}`}
                    endpoint={endpoint}
                    onOpenAddressExplorer={onOpenAddressExplorer}
                  />
                ))
              ) : (
                <SignatureConfirmRow label={ownLabel}>
                  <FromValue accountId={accountId} networkId={networkId} />
                </SignatureConfirmRow>
              )}
              {moreRows.map((row) => (
                <SignatureConfirmRow
                  key={row.label}
                  label={row.label}
                  onPress={row.onPress}
                >
                  {row.value ? (
                    <SizableText size="$bodyMd">{row.value}</SizableText>
                  ) : null}
                </SignatureConfirmRow>
              ))}
            </YStack>
          </HeightTransition>
        </>
      ) : null}
    </YStack>
  );
}
