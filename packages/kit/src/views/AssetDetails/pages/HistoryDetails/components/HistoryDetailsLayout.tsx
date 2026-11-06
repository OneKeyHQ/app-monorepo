import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  ActionList,
  Badge,
  HeightTransition,
  SizableText,
  Spinner,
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
  SignatureConfirmMoreToggle,
  SignatureConfirmRow,
} from '@onekeyhq/kit/src/views/SignatureConfirm/components/SignatureConfirmPage/SignatureConfirmRow';
import {
  AddressText,
  FromValue,
  NetworkValue,
} from '@onekeyhq/kit/src/views/SignatureConfirm/components/SignatureConfirmPage/SignatureConfirmValues';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EDecodedTxDirection } from '@onekeyhq/shared/types/tx';

// The hash shows its first 10 and last 8 characters; the menu copies it whole.
const HASH_SHOWN_MAX = 20;

export type IHistoryDetailsHero =
  | {
      kind: 'transfer';
      icon: string;
      isNFT?: boolean;
      symbol: string;
      amount: string;
      direction?: EDecodedTxDirection;
      fiatValue?: string;
    }
  | { kind: 'approval'; icon: string; text: string };

export type IHistoryDetailsStatus = {
  label: string;
  color: ISizableTextProps['color'];
  isConfirming: boolean;
  subtitle?: string;
  badge?: string;
};

// A row naming one side of a privacy chain's transaction: an address, which a tap offers to copy (and to see in the
// explorer when it is a public one), or the name of a pool, which has nothing to copy.
export type IHistoryDetailsEndpoint = {
  label: string;
  testID?: string;
  description?: ReactNode;
} & ({ address: string; isPublic?: boolean } | { text: string });

// What a row's menu copies and where its explorer link goes.
type IRowMenu = {
  label: string;
  copyText: string;
  copyLabel: string;
  onOpenExplorer?: () => void;
};

// A row whose value is an address or a hash: a tap opens a menu to copy it or see it in the explorer (S8.1).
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
          aria-label={menu.label}
          mx="$-3"
          px="$3"
          borderRadius="$2"
          borderCurve="continuous"
          cursor="pointer"
          hoverStyle={{ bg: '$bgHover' }}
          pressStyle={{ bg: '$bgActive' }}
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
            endpoint.isPublic && onOpenAddressExplorer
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
  const isIn =
    hero.kind === 'transfer' && hero.direction === EDecodedTxDirection.IN;
  // The amount steps down as the confirm page's does until it fits one line (a Bitcoin amount often needs it).
  const [step, setStep] = useState(0);
  const amountRef = useRef<TamaguiElement>(null);
  const heroStep = HERO_AMOUNT_STEPS.single[step];
  const fitToHeight = useCallback(
    (height: number) => {
      if (
        step < HERO_AMOUNT_LAST_STEP &&
        height > fs(heroStep.lineHeight) * 1.5
      ) {
        setStep(step + 1);
      }
    },
    [heroStep.lineHeight, step],
  );
  const amountText =
    hero.kind === 'transfer' ? `${hero.amount} ${hero.symbol}` : '';
  useLayoutEffect(() => {
    readHeroAmountHeight(amountRef.current, fitToHeight);
  }, [amountText, fitToHeight]);
  return (
    <XStack gap="$3" alignItems="center" pb="$4">
      <Token
        size={hero.kind === 'transfer' ? heroStep.tokenSize : 'xl'}
        isNFT={hero.kind === 'transfer' ? hero.isNFT : undefined}
        tokenImageUri={hero.icon}
        networkImageUri={isAllNetworks ? networkIcon : undefined}
        showNetworkIcon={isAllNetworks}
        networkId={networkId}
      />
      <YStack flexShrink={1} minWidth={0}>
        {hero.kind === 'approval' ? (
          // An approval reads as words, a size down so it usually fits one line on a phone.
          <SizableText size="$heading2xl">{hero.text}</SizableText>
        ) : (
          // The sign is the confirm page's hero sign: a true minus, not a hyphen. Text doesn't report its size, so the
          // line sits in a view that does.
          <YStack
            ref={amountRef}
            onLayout={(event) => fitToHeight(event.nativeEvent.layout.height)}
          >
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
                formatterOptions={{
                  tokenSymbol: hero.isNFT ? '' : hero.symbol,
                }}
              >
                {hero.amount}
              </NumberSizeableTextWrapper>
            </SizableText>
          </YStack>
        )}
        {hero.kind === 'transfer' && hero.fiatValue ? (
          <NumberSizeableTextWrapper
            hideValue
            size="$bodyMd"
            color="$textSubdued"
            formatter="value"
            formatterOptions={{ currency: currencySymbol }}
          >
            {hero.fiatValue}
          </NumberSizeableTextWrapper>
        ) : null}
      </YStack>
    </XStack>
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
  feeRows?: { label: string; value: string }[];
  fee: ReactNode;
  // The other side of the transaction: whom it was sent to or came from, or what an approval lets spend.
  counterparty?: { label: string; address: string; description?: ReactNode };
  // A privacy chain's sides in place of the counterparty and the own row: the other side among the rows, the
  // wallet's own under Show more.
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
            <SizableText size="$bodyMd">{row.value}</SizableText>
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
      <SignatureConfirmMoreToggle
        isOpen={isMoreOpen}
        onPress={() => setIsMoreOpen((open) => !open)}
      />
      <HeightTransition hide={!isMoreOpen}>
        <YStack testID="history-details-more">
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
    </YStack>
  );
}
