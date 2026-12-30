import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Badge,
  Button,
  HeightTransition,
  Icon,
  SizableText,
  Skeleton,
  Spinner,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IKeyOfIcons, ISizableTextProps } from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import { fs } from '@onekeyhq/components/src/utils/scale';
import { AddressInfo } from '@onekeyhq/kit/src/components/AddressInfo';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import {
  CONFIRM_WIDE_LINE,
  ConfirmModalSizeProvider,
  useConfirmModalSize,
  useIsConfirmWide,
} from '@onekeyhq/kit/src/views/SignatureConfirm/components/ConfirmSheet/ConfirmModalSize';
import {
  HERO_AMOUNT_LAST_STEP,
  HERO_AMOUNT_STEPS,
  readHeroAmountHeight,
} from '@onekeyhq/kit/src/views/SignatureConfirm/components/SignatureConfirmComponents/heroAmountFit';
import {
  SignatureConfirmAccountValue,
  SignatureConfirmAddressValue,
} from '@onekeyhq/kit/src/views/SignatureConfirm/components/SignatureConfirmPage/SignatureConfirmAddressZoom';
import { SignatureConfirmCopyValue } from '@onekeyhq/kit/src/views/SignatureConfirm/components/SignatureConfirmPage/SignatureConfirmCopyValue';
import {
  SignatureConfirmLabelColumn,
  SignatureConfirmMoreToggle,
  SignatureConfirmRow,
  SignatureConfirmValueText,
  useSignatureConfirmValueAlign,
} from '@onekeyhq/kit/src/views/SignatureConfirm/components/SignatureConfirmPage/SignatureConfirmRow';
import { NetworkValue } from '@onekeyhq/kit/src/views/SignatureConfirm/components/SignatureConfirmPage/SignatureConfirmValues';
import { useSettingsValuePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EDecodedTxDirection } from '@onekeyhq/shared/types/tx';

// The hash shows its first 10 and last 8 characters, and copies whole.
const HASH_SHOWN_MAX = 20;
// A long unbroken value (a Lightning preimage) is cut into even lines of up to 22 characters, as an address is.
const LONG_LINE_MAX = 22;

function LongValueText({ value }: { value: string }) {
  const valueAlign = useSignatureConfirmValueAlign();
  const lineSize = Math.ceil(
    value.length / Math.ceil(value.length / LONG_LINE_MAX),
  );
  const lines: string[] = [];
  for (let start = 0; start < value.length; start += lineSize) {
    lines.push(value.slice(start, start + lineSize));
  }
  return (
    <YStack alignItems={valueAlign.items}>
      {lines.map((line, index) => (
        <SizableText key={index} size="$bodyMd" fontFamily="$monoRegular">
          {line}
        </SizableText>
      ))}
    </YStack>
  );
}

// One line of what moved: an amount (an NFT's name in place of a symbol) with its fiat value under it, an approval in
// words, or the "+N assets" that stand for the rest. An amount not read is empty.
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
  // hasAmount: the words carry an allowance, hidden with the other amounts when values are hidden (a revoke's carry none).
  | { kind: 'approval'; icon: string; text: string; hasAmount: boolean }
  | { kind: 'overflow'; text: string; isNFT?: boolean }
  // What moved can't be read and the line says why, in words by a chip of its own (a private transfer's lock).
  | { kind: 'note'; icon: IKeyOfIcons; text: string };

export type IHistoryDetailsHero = { rows: IHistoryDetailsHeroRow[] };

export type IHistoryDetailsStatus = {
  label: string;
  color: ISizableTextProps['color'];
  isConfirming: boolean;
  subtitle?: string;
  badge?: string;
};

// A row naming one side of a transaction when there are several: an address, which a tap opens large to copy (and ↗
// shows in the explorer when this network's knows it), or a name such as a privacy chain's pool, with nothing to copy.
export type IHistoryDetailsEndpoint = {
  label: string;
  testID?: string;
  description?: ReactNode;
} & (
  | {
      address: string;
      // The address's own network, where it isn't the transaction's.
      networkId?: string;
      hasExplorer?: boolean;
    }
  | { text: string }
);

// What an address goes by (its wallet account, its contact, what the server calls it), under it and lined up as it is:
// at the row's end on a phone, at the labels' column in the desktop modal.
export function HistoryAddressInfo(
  props: Omit<ComponentProps<typeof AddressInfo>, 'align'>,
) {
  const valueAlign = useSignatureConfirmValueAlign();
  return <AddressInfo {...props} align={valueAlign.items} />;
}

// A row whose value is a hash or a chain's detail (a tag, a preimage): a tap on it copies it, and ↗ beside it shows it in
// the explorer (S8.1).
function CopyRow({
  label,
  text,
  copyLabel,
  onOpenExplorer,
  alignTop,
  isValueWhole = true,
  description,
  children,
}: {
  label: string;
  text: string;
  copyLabel: string;
  onOpenExplorer?: () => void;
  alignTop?: boolean;
  isValueWhole?: boolean;
  // Under the value, such as whose address it is.
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SignatureConfirmRow
      label={label}
      alignTop={alignTop}
      isValueWhole={isValueWhole}
    >
      <SignatureConfirmCopyValue
        label={label}
        text={text}
        copyLabel={copyLabel}
        onOpenExplorer={onOpenExplorer}
        note={description}
      >
        {children}
      </SignatureConfirmCopyValue>
    </SignatureConfirmRow>
  );
}

// A row whose value is an address: a tap opens it large, where it is copied, and ↗ beside it shows it in the explorer.
function AddressRow({
  label,
  address,
  onOpenExplorer,
  description,
  isFlagged,
}: {
  label: string;
  address: string;
  onOpenExplorer?: () => void;
  // Under the address, such as whose it is.
  description?: ReactNode;
  isFlagged?: boolean;
}) {
  return (
    <SignatureConfirmRow label={label} alignTop isValueWhole>
      <SignatureConfirmAddressValue
        label={label}
        address={address}
        onOpenExplorer={onOpenExplorer}
        note={description}
        isFlagged={isFlagged}
      />
    </SignatureConfirmRow>
  );
}

function EndpointRow({
  endpoint,
  onOpenAddressExplorer,
  isFlaggedAddress,
}: {
  endpoint: IHistoryDetailsEndpoint;
} & Pick<
  IHistoryDetailsLayoutProps,
  'onOpenAddressExplorer' | 'isFlaggedAddress'
>) {
  const valueAlign = useSignatureConfirmValueAlign();
  if ('text' in endpoint) {
    return (
      <YStack testID={endpoint.testID}>
        <SignatureConfirmRow label={endpoint.label} alignTop>
          <SignatureConfirmValueText textAlign={valueAlign.text}>
            {endpoint.text}
          </SignatureConfirmValueText>
          {endpoint.description}
        </SignatureConfirmRow>
      </YStack>
    );
  }
  const { address } = endpoint;
  return (
    <YStack testID={endpoint.testID}>
      <AddressRow
        label={endpoint.label}
        address={address}
        onOpenExplorer={
          endpoint.hasExplorer && onOpenAddressExplorer
            ? () => onOpenAddressExplorer(address)
            : undefined
        }
        description={endpoint.description}
        isFlagged={isFlaggedAddress?.(address, endpoint.networkId)}
      />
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
    row.kind !== 'overflow' &&
    row.kind !== 'note' &&
    !(isSingle && row.kind === 'approval');
  const amountRef = useRef<TamaguiElement>(null);
  const [{ hideValue: isValueHidden }] = useSettingsValuePersistAtom();
  // A line that carries its worth fits only whole, as the confirm page's: any wrap steps the amounts down, and past the
  // last step the worth takes its own line, close under the amount.
  const [isWorthBelow, setIsWorthBelow] = useState(false);
  if (isWorthBelow && step < HERO_AMOUNT_LAST_STEP) {
    setIsWorthBelow(false);
  }
  const isWorthOnLine =
    row.kind === 'transfer' && Boolean(row.fiatValue) && !isWorthBelow;
  const wrapLimit = isWorthOnLine ? 1.25 : 1.5;
  const fitToHeight = useCallback(
    (height: number) => {
      if (!isFitted || height <= fs(heroStep.lineHeight) * wrapLimit) {
        return;
      }
      if (step < HERO_AMOUNT_LAST_STEP) {
        onWrap(step);
      } else if (isWorthOnLine) {
        setIsWorthBelow(true);
      }
    },
    [heroStep.lineHeight, isFitted, isWorthOnLine, onWrap, step, wrapLimit],
  );
  const rowText =
    row.kind === 'transfer'
      ? `${row.amount} ${row.symbol} ${row.fiatValue ?? ''}`
      : row.text;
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
  if (row.kind === 'note') {
    // Alone it leads as a lone approval does: a token's size, its words a size down from an amount.
    return (
      <XStack gap="$3" alignItems="center">
        <Stack
          w={isSingle ? '$12' : '$10'}
          h={isSingle ? '$12' : '$10'}
          borderRadius="$full"
          bg="$bgStrong"
          justifyContent="center"
          alignItems="center"
        >
          <Icon name={row.icon} size="$6" color="$iconSubdued" />
        </Stack>
        <SizableText
          size={isSingle ? '$heading2xl' : '$bodyLgMedium'}
          color="$textSubdued"
        >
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
            // An allowance hides with the other amounts when values are hidden, as on today's page; a revoke carries
            // none. The words stay out of the number formatter, which would log them.
            <SizableText size={isSingle ? '$heading2xl' : heroStep.size}>
              {row.hasAmount && isValueHidden ? '****' : row.text}
            </SizableText>
          ) : null}
          {/* An amount not read: a dash in its place, as today's page writes it; a long one, so it doesn't read as a minus. */}
          {row.kind === 'transfer' && !row.amount ? (
            <SizableText size={heroStep.size} color="$textSubdued">
              {`— ${row.symbol}`}
            </SizableText>
          ) : null}
          {row.kind === 'transfer' && row.amount ? (
            // The sign is the confirm page's hero sign: a true minus, not a hyphen. Its zeros are written out, as the fee's
            // are.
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
                  tokenSymbol: row.symbol,
                  keepLeadingZero: true,
                }}
              >
                {row.amount}
              </NumberSizeableTextWrapper>
              {/* Its worth follows on the line, a space of the amount's size after it, small and subdued. */}
              {isWorthOnLine ? (
                <>
                  {' '}
                  <NumberSizeableTextWrapper
                    hideValue
                    size="$bodyLg"
                    color="$textSubdued"
                    formatter="value"
                    formatterOptions={{ currency: currencySymbol }}
                  >
                    {row.fiatValue}
                  </NumberSizeableTextWrapper>
                </>
              ) : null}
            </SizableText>
          ) : null}
        </YStack>
        {row.kind === 'transfer' && row.fiatValue && isWorthBelow ? (
          <NumberSizeableTextWrapper
            hideValue
            size="$bodyLg"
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

// What moved, as the confirm page's result: all the amounts step down together until each fits one line with its fiat
// value (one amount 40, 32, 28; several 28, 24, 20; a Bitcoin amount often needs it).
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
  // In the desktop modal, the line under the amounts has 24 on each side, as the confirmation's: the first row brings
  // 12 of its own.
  const heroPb = useIsConfirmWide() ? '$6' : '$4';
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
    // Nothing it moved could be read, said as quietly as on the confirm page (result card 4).
    return (
      <YStack pb={heroPb}>
        <SizableText size="$bodyLg" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.tx_confirm_no_asset_changes__title,
          })}
        </SizableText>
      </YStack>
    );
  }
  return (
    <YStack gap="$3" pb={heroPb}>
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
    <AddressRow
      label={intl.formatMessage({
        id: ETranslations.history_notification_receiver_label,
      })}
      address={address}
      onOpenExplorer={
        onOpenExplorer ? () => onOpenExplorer(address) : undefined
      }
    />
  );
}

export type IHistoryDetailsTxKey =
  | { status: 'available'; value: string }
  | { status: 'requiresDevice'; isRevealing: boolean; onReveal: () => void };

type IHistoryDetailsLayoutProps = {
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
  feeLabel: string;
  fee: ReactNode;
  // The other side of the transaction: whom it was sent to or came from, or what an approval lets spend.
  counterparty?: {
    label: string;
    address: string;
    description?: ReactNode;
    // A private address (a Starknet private sender) is read and copied in the wallet only: no explorer is asked about it.
    isPrivate?: boolean;
  };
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
  // The own side's address when the account holds many (Bitcoin's): the one this transaction used, or null when it
  // used several. Left out, the row shows the account's own address.
  ownAddress?: string | null;
  txid: string;
  txKey?: IHistoryDetailsTxKey;
  notificationAccountId?: string;
  onOpenAddressExplorer?: (address: string) => void;
  // Whether the server warns about an address, whose ends then stay plain as on the confirm page. It is on the
  // transaction's network unless one is given.
  isFlaggedAddress?: (address: string, networkId?: string) => boolean;
  onOpenTxExplorer?: () => void;
  // Blocks that follow the rows, such as the source of funds check.
  extra?: ReactNode;
  // A row that opens a page (Bitcoin's inputs and outputs) has no value and ends in ›.
  moreRows: { label: string; value?: string; onPress?: () => void }[];
};

// The new history detail (S8.1): what moved, then its status, time, network, fee, the other side and the hash; the
// wallet's own account and the chain's numbers fold under Show more in a narrow window. Speed up and cancel are the
// page's footer.
function HistoryDetailsContent({
  accountId,
  networkId,
  networkIcon,
  isAllNetworks,
  currencySymbol,
  hero,
  status,
  time,
  feeRows,
  feeLabel,
  fee,
  counterparty,
  endpoints,
  detailRows,
  ownLabel,
  ownAddress,
  txid,
  txKey,
  notificationAccountId,
  onOpenAddressExplorer,
  isFlaggedAddress,
  onOpenTxExplorer,
  extra,
  moreRows,
}: IHistoryDetailsLayoutProps) {
  const intl = useIntl();
  const isWide = useIsConfirmWide();
  const valueAlign = useSignatureConfirmValueAlign();
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  // In the desktop modal the details always show, as the confirmation's do.
  const isMoreShown = isWide || isMoreOpen;
  const moreRef = useRef<TamaguiElement | null>(null);
  const hasMore = !endpoints || endpoints.own.length > 0 || moreRows.length > 0;
  useEffect(() => {
    const element = moreRef.current as unknown as HTMLElement | null;
    if (platformEnv.isNative || !element) {
      return;
    }
    if (isMoreShown) {
      element.removeAttribute('inert');
    } else {
      element.setAttribute('inert', '');
    }
  }, [hasMore, isMoreShown]);
  const moreContent = (
    <>
      {endpoints ? (
        endpoints.own.map((endpoint, index) => (
          <EndpointRow
            key={`${endpoint.label}-${index}`}
            endpoint={endpoint}
            onOpenAddressExplorer={onOpenAddressExplorer}
            isFlaggedAddress={isFlaggedAddress}
          />
        ))
      ) : (
        <SignatureConfirmRow label={ownLabel}>
          <SignatureConfirmAccountValue
            accountId={accountId}
            networkId={networkId}
            label={ownLabel}
            usedAddress={ownAddress}
            onOpenExplorer={onOpenAddressExplorer}
          />
        </SignatureConfirmRow>
      )}
      {moreRows.map((row) => (
        <SignatureConfirmRow
          key={row.label}
          label={row.label}
          onPress={row.onPress}
        >
          {row.value ? (
            <SignatureConfirmValueText>{row.value}</SignatureConfirmValueText>
          ) : null}
        </SignatureConfirmRow>
      ))}
    </>
  );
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
        {...(isWide
          ? CONFIRM_WIDE_LINE
          : ({
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: '$borderSubdued',
            } as const))}
        pt={isWide ? '$3' : '$1'}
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
            <SizableText
              size="$bodySm"
              color="$textSubdued"
              textAlign={valueAlign.text}
            >
              {status.subtitle}
            </SizableText>
          ) : null}
        </SignatureConfirmRow>
        <SignatureConfirmRow
          label={intl.formatMessage({ id: ETranslations.global_time })}
        >
          <SignatureConfirmValueText>{time}</SignatureConfirmValueText>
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
              <SignatureConfirmValueText>{row.value}</SignatureConfirmValueText>
            )}
          </SignatureConfirmRow>
        ))}
        <SignatureConfirmRow label={feeLabel}>{fee}</SignatureConfirmRow>
        {endpoints?.main.map((endpoint, index) => (
          <EndpointRow
            key={`${endpoint.label}-${index}`}
            endpoint={endpoint}
            onOpenAddressExplorer={onOpenAddressExplorer}
            isFlaggedAddress={isFlaggedAddress}
          />
        ))}
        {!endpoints && counterparty ? (
          <AddressRow
            label={counterparty.label}
            address={counterparty.address}
            onOpenExplorer={
              onOpenAddressExplorer && !counterparty.isPrivate
                ? () => onOpenAddressExplorer(counterparty.address)
                : undefined
            }
            description={counterparty.description}
            isFlagged={isFlaggedAddress?.(counterparty.address)}
          />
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
          <CopyRow
            key={row.label}
            alignTop
            label={row.label}
            text={row.value}
            copyLabel={intl.formatMessage({ id: ETranslations.global_copy })}
            isValueWhole={Boolean(row.isLong)}
          >
            {row.isLong ? (
              <LongValueText value={row.value} />
            ) : (
              <SignatureConfirmValueText textAlign={valueAlign.text}>
                {row.value}
              </SignatureConfirmValueText>
            )}
          </CopyRow>
        ))}
        <CopyRow
          label={intl.formatMessage({
            id: ETranslations.global_transaction_id,
          })}
          text={txid}
          copyLabel={intl.formatMessage({ id: ETranslations.global_copy })}
          onOpenExplorer={onOpenTxExplorer}
        >
          <SizableText size="$bodyMd" fontFamily="$monoRegular">
            {txid.length > HASH_SHOWN_MAX
              ? `${txid.slice(0, 10)}…${txid.slice(-8)}`
              : txid}
          </SizableText>
        </CopyRow>
        {txKey?.status === 'available' ? (
          <CopyRow
            alignTop
            label={intl.formatMessage({
              id: ETranslations.tx_history_tx_key__title,
            })}
            text={txKey.value}
            copyLabel={intl.formatMessage({ id: ETranslations.global_copy })}
          >
            <LongValueText value={txKey.value} />
          </CopyRow>
        ) : null}
        {txKey?.status === 'requiresDevice' ? (
          <SignatureConfirmRow
            label={intl.formatMessage({
              id: ETranslations.tx_history_tx_key__title,
            })}
          >
            <Button
              testID="history-details-xmr-tx-key-reveal"
              size="small"
              variant="secondary"
              loading={txKey.isRevealing}
              onPress={txKey.onReveal}
            >
              {intl.formatMessage({ id: ETranslations.global_view })}
            </Button>
          </SignatureConfirmRow>
        ) : null}
      </YStack>
      {extra}
      {/* Nothing to fold (a Lightning payment names only its own side, among the rows): no Show more. */}
      {hasMore && isWide ? (
        // In the desktop modal they show under a line of their own, as the confirmation's details do.
        <YStack
          ref={moreRef}
          testID="history-details-more"
          mt="$3"
          pt="$3"
          {...CONFIRM_WIDE_LINE}
        >
          {moreContent}
        </YStack>
      ) : null}
      {hasMore && !isWide ? (
        <>
          <SignatureConfirmMoreToggle
            isOpen={isMoreOpen}
            onPress={() => setIsMoreOpen((open) => !open)}
          />
          {/* The transition clips what it opens, and a row's hover reaches a little past its words: the clip reaches as
          far, the rows keeping their place. */}
          <YStack mx="$-2">
            <HeightTransition hide={!isMoreOpen}>
              {/* Folded away, its rows are neither read out nor reached with Tab. */}
              <YStack
                ref={moreRef}
                testID="history-details-more"
                px="$2"
                aria-hidden={!isMoreOpen}
              >
                {moreContent}
              </YStack>
            </HeightTransition>
          </YStack>
        </>
      ) : null}
    </YStack>
  );
}

// The page shows with the new layout alone. In the desktop modal it lays out as the confirmation does there: its labels
// in a column, its values at it and a step stronger, its details shown under a line of their own.
export function HistoryDetailsLayout(props: IHistoryDetailsLayoutProps) {
  const { contextValue, isWide } = useConfirmModalSize(true);
  return (
    <ConfirmModalSizeProvider value={contextValue}>
      <SignatureConfirmLabelColumn isEnabled={isWide}>
        <HistoryDetailsContent {...props} />
      </SignatureConfirmLabelColumn>
    </ConfirmModalSizeProvider>
  );
}
