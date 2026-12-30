import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { useIntl } from 'react-intl';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import {
  HeightTransition,
  Icon,
  ScrollView,
  SizableText,
  Skeleton,
  XStack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
import type { IScrollViewRef, ISizableTextProps } from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { openExplorerAddressUrl } from '@onekeyhq/kit/src/utils/explorerUtils';
import type { IApproveInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EParseTxComponentType,
  ETransferDirection,
} from '@onekeyhq/shared/types/signatureConfirm';

import {
  getLeadLines,
  isFlaggedAddress,
} from '../../pageModel/signatureConfirmPageModel';
import { SignatureConfirmTestIDs } from '../../testIDs';
import { formatHeroRefundAmount } from '../../utils/exactAmount';
import { useConfirmFlaggedRowRef } from '../ConfirmSheet/ConfirmFooterRoom';
import {
  CONFIRM_HAIRLINE_WIDTH,
  CONFIRM_WIDE_LINE,
  useIsConfirmWide,
} from '../ConfirmSheet/ConfirmModalSize';
import {
  useConfirmSheetFold,
  useConfirmSheetHairlineScale,
  useConfirmSheetReveal,
  useIsConfirmSheetEasingHeight,
} from '../ConfirmSheet/ConfirmSheetHeight';
import {
  Assets,
  HERO_AMOUNT_LAST_STEP,
  HeroAmountFitContext,
  formatSignatureDateTime,
  formatSignatureTimeAsDate,
} from '../SignatureConfirmComponents';
import { cleanHeroName } from '../SignatureConfirmComponents/heroAmountFit';

import {
  SignatureConfirmAccountValue,
  SignatureConfirmAddressValue,
} from './SignatureConfirmAddressZoom';
import { SignatureConfirmCopyValue } from './SignatureConfirmCopyValue';
import {
  SignatureConfirmRow as Row,
  SignatureConfirmLabelColumn,
  SignatureConfirmMoreToggle,
  SignatureConfirmSkeletonRow,
  SignatureConfirmValueText,
  setInertOnWeb,
} from './SignatureConfirmRow';
import {
  AddressText,
  NativeAmountValue,
  NetworkRouteValue,
  NetworkValue,
  SignatureConfirmTags,
  shortenComparedAddress,
  shortenLightningInvoice,
} from './SignatureConfirmValues';

import type {
  ISignatureConfirmMessageContent,
  ISignatureConfirmMessageField,
} from '../../pageModel/signatureConfirmMessage';
import type {
  ISignatureConfirmPageAsset,
  ISignatureConfirmPageKind,
  ISignatureConfirmPageLeadLine,
  ISignatureConfirmPageModel,
  ISignatureConfirmPageRow,
  ISignatureConfirmPageTimeRole,
  ISignatureConfirmPageTitle,
  ISignatureConfirmPageTitleKey,
} from '../../pageModel/signatureConfirmPageModel';
import type { IntlShape } from 'react-intl';
import type { HostInstance } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

// The times a request runs out by are named for what runs out and read as dates (S7.3, T5.1, T1.11); a time the app
// can't place keeps the server's label and wording.
const TIME_ROWS: Record<
  Exclude<ISignatureConfirmPageTimeRole, 'other'>,
  { labelId: ETranslations; neverId: ETranslations }
> = {
  signatureDeadline: {
    labelId: ETranslations.tx_confirm_signature_valid_until__title,
    neverId: ETranslations.global_forever,
  },
  approvalExpiry: {
    labelId: ETranslations.tx_confirm_approval_expires__title,
    neverId: ETranslations.global_never,
  },
  orderExpiry: {
    labelId: ETranslations.tx_confirm_order_valid_until__title,
    neverId: ETranslations.global_forever,
  },
};

const TITLE_IDS: Partial<Record<ISignatureConfirmPageTitleKey, ETranslations>> =
  {
    send: ETranslations.global_send,
    swap: ETranslations.global_swap,
    approval: ETranslations.sig_approval_label,
    revoke: ETranslations.global_revoke,
    contractInteraction: ETranslations.transaction__contract_interaction,
    signatureRequest: ETranslations.sig_signature_request_label,
    signMessage: ETranslations.message_signing_sign_action,
    speedUp: ETranslations.global_speed_up,
    cancelTransaction: ETranslations.tx_confirm_cancel_transaction__title,
    multisigSignature: ETranslations.tx_confirm_multisig_signature__title,
  };

// The words a multisig's server-sent operation is read in (T5.12); any other operation keeps the server's word.
const OPERATION_WORDS = new Map<string, ETranslations>([
  ['CALL', ETranslations.tx_confirm_operation_call__title],
  ['DELEGATECALL', ETranslations.tx_confirm_operation_delegate_call__title],
]);
// A contract's function name as its code spells it (exactInputSingle) reads like an address; a word (Login) stays a word.
const CONTRACT_FUNCTION_NAME = /^[a-z_][A-Za-z0-9_]*$/;

// The theme's greys carry their alpha in the hex (#rrggbbaa), which a gradient's stop drops on iOS and draws black; the
// stop takes it as its own opacity instead.
function toGradientStop(color: string) {
  const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color);
  if (!hex) {
    return { stopColor: color };
  }
  return {
    stopColor: `#${hex[1]}`,
    stopOpacity: hex[2] ? Number.parseInt(hex[2], 16) / 255 : 1,
  };
}

// Between what a swap pays and what it gets (T1.1): a short grey arrow under the paid token's icon, lighter where it
// leaves and darker toward what you get.
function SwapArrow() {
  const theme = useTheme();
  return (
    <YStack aria-hidden ml="$3.5" width={12} height={24}>
      <Svg width={12} height={24} viewBox="0 0 12 24">
        <Defs>
          {/* A straight line has no width to stretch a gradient over, so it is laid on the arrow's own points. */}
          <LinearGradient
            id="swap-arrow"
            x1="0"
            y1="6"
            x2="0"
            y2="17.5"
            gradientUnits="userSpaceOnUse"
          >
            <Stop offset="0" {...toGradientStop(theme.borderSubdued.val)} />
            <Stop offset="1" {...toGradientStop(theme.iconSubdued.val)} />
          </LinearGradient>
        </Defs>
        <Path
          d="M6 6V17.5M3 14.5L6 17.5L9 14.5"
          fill="none"
          stroke="url(#swap-arrow)"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </YStack>
  );
}

// A title the app has no words for yet keeps the server's.
export function getSignatureConfirmPageTitle({
  intl,
  title,
  fallback,
}: {
  intl: IntlShape;
  title: ISignatureConfirmPageTitle;
  fallback: string;
}) {
  if (title.source === 'server') {
    return title.text;
  }
  const id = TITLE_IDS[title.key];
  return id ? intl.formatMessage({ id }) : fallback;
}

type IProps = {
  // Until the request is read there is no model: the page is its skeleton (S1.1).
  model?: ISignatureConfirmPageModel;
  kind: ISignatureConfirmPageKind;
  accountId: string;
  networkId: string;
  approveInfo?: IApproveInfo;
  isSendNativeTokenOnly?: boolean;
  nativeTokenTransferAmountToUpdate?: {
    isMaxSend: boolean;
    amountToUpdate: string;
  };
  // The request's own viewers for now: the message, and the raw data or message under Show more.
  renderMessage?: () => ReactNode;
  renderDetails?: () => ReactNode;
  // The nonce on its own, for a request that has no data worth a look.
  renderNonce?: () => ReactNode;
  // The network fee's own row. It sits in the same place from the skeleton on, so its estimate never starts over.
  renderFee?: () => ReactNode;
  // MEV protection's row, under Show more.
  renderMev?: () => ReactNode;
  // What stands in the way of the network itself, under its row: a custom RPC that isn't responding (S5.1).
  renderNetworkNote?: () => ReactNode;
  // What stands in the way of the account, under the From row: a wallet that isn't backed up (S5.2).
  renderFromNote?: () => ReactNode;
  // The address the request spends from when it isn't the account's own (Zcash's shielded one), for the From row.
  fromSpendAddress?: string | null;
  // A bridge moves what it takes on one network and gives on another: the network it is received on. The Network row
  // then shows the way from the network the request is signed on to this one, and the amounts name no network.
  bridgeToNetworkId?: string;
  // A tap on an approval's amount opens its choices in place (T4.1), or in the desktop modal under the amount.
  onEditApproval?: (anchor: TamaguiElement | null) => void;
  // Rows of the page's own, after the request's under a line of their own: a batch's transactions (T2.10).
  renderGroup?: () => ReactNode;
};

const ADDRESS_PATTERN = /^0x[\da-f]{40}$/i;

// Folded, Show more ends the page with a row's padding under it, so it keeps with the rows above rather than the button
// under the page; open, its last row ends the page as any row does.
const FOLDED_MORE_PB = 12;

function MessageFields({
  fields,
}: {
  fields: ISignatureConfirmMessageField[];
}) {
  return (
    <YStack gap="$2">
      {fields.map((field, index) =>
        'fields' in field ? (
          <YStack key={index} gap="$2">
            <SizableText size="$bodyMd" color="$textSubdued">
              {field.label}
            </SizableText>
            <YStack pl="$3">
              <MessageFields fields={field.fields} />
            </YStack>
          </YStack>
        ) : (
          <XStack key={index} gap="$3" alignItems="flex-start">
            <SizableText
              size="$bodyMd"
              color="$textSubdued"
              width={88}
              flexShrink={0}
            >
              {field.label}
            </SizableText>
            <YStack flex={1} minWidth={0}>
              {ADDRESS_PATTERN.test(field.value) ? (
                <SignatureConfirmAddressValue
                  label={field.label}
                  address={field.value}
                  align="left"
                />
              ) : (
                <SizableText
                  size="$bodyMd"
                  style={{ overflowWrap: 'anywhere' }}
                >
                  {field.value}
                </SizableText>
              )}
            </YStack>
          </XStack>
        ),
      )}
    </YStack>
  );
}

// The tallest a message stands before it scrolls in its card: about half of what the page shows, so the site, network
// and account under it stay in view however long it is.
const MESSAGE_MAX_HEIGHT = 280;
// How far a fade reaches into the card from an edge the message runs on past, and the room it leaves at the card's right
// for the scrollbar, which stays sharp.
const MESSAGE_FADE_HEIGHT = 32;
const MESSAGE_FADE_RIGHT = 8;
// The fade's opacity from the edge in, eased (1 − smoothstep) so it ends without a band.
const MESSAGE_FADE_STOPS = [
  [0, 1],
  [0.25, 0.84],
  [0.5, 0.5],
  [0.75, 0.16],
  [1, 0],
] as const;

// An edge fades in as the message runs on past it, fully once a fade's height of it is out of sight there.
function getMessageFadeOpacity(hiddenPast: number) {
  return Math.min(1, Math.max(0, hiddenPast / MESSAGE_FADE_HEIGHT));
}

// The card's own color over the edge of a message that goes on past it, so it reads as going on.
function MessageEdgeFade({
  edge,
  opacity,
}: {
  edge: 'top' | 'bottom';
  opacity: SharedValue<number>;
}) {
  const theme = useTheme();
  const stop = toGradientStop(theme.bgSubdued.val);
  const stopOpacity = stop.stopOpacity ?? 1;
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  const isTop = edge === 'top';
  const id = `message-fade-${edge}`;
  return (
    <Animated.View
      aria-hidden
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          left: 0,
          right: MESSAGE_FADE_RIGHT,
          height: MESSAGE_FADE_HEIGHT,
          ...(isTop ? { top: 0 } : { bottom: 0 }),
        },
        style,
      ]}
    >
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient
            id={id}
            x1="0"
            y1={isTop ? '0' : '1'}
            x2="0"
            y2={isTop ? '1' : '0'}
          >
            {MESSAGE_FADE_STOPS.map(([offset, alpha]) => (
              <Stop
                key={offset}
                offset={offset}
                stopColor={stop.stopColor}
                stopOpacity={stopOpacity * alpha}
              />
            ))}
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

// A message reads as written, on a card: text in the page's type, typed data field by field under its type and app, and
// bytes that aren't text in mono; the footer's card says nobody could read them (T1.12).
export function SignatureConfirmMessage({
  content,
}: {
  content: ISignatureConfirmMessageContent;
}) {
  const scrollRef = useRef<IScrollViewRef>(null);
  // Where the message stands in its card: how far it is scrolled, how tall it is, and how much of it the card shows.
  const metricsRef = useRef({ offset: 0, contentHeight: 0, viewportHeight: 0 });
  const topFade = useSharedValue(0);
  const bottomFade = useSharedValue(0);
  const updateFades = useCallback(() => {
    const { offset, contentHeight, viewportHeight } = metricsRef.current;
    topFade.value = getMessageFadeOpacity(offset);
    bottomFade.value = getMessageFadeOpacity(
      contentHeight - viewportHeight - offset,
    );
  }, [bottomFade, topFade]);
  let body: ReactNode;
  if (content.kind === 'text') {
    body = (
      <SizableText size="$bodyMd" style={{ overflowWrap: 'anywhere' }}>
        {content.text}
      </SizableText>
    );
  } else if (content.kind === 'raw') {
    body = (
      <SizableText
        size="$bodyMd"
        fontFamily="$monoRegular"
        style={{ wordBreak: 'break-all' }}
      >
        {content.raw}
      </SizableText>
    );
  } else {
    body = (
      <>
        {content.title || content.app ? (
          <XStack justifyContent="space-between" alignItems="baseline" gap="$3">
            <SizableText size="$bodyMdMedium">{content.title}</SizableText>
            <SizableText size="$bodySm" color="$textSubdued">
              {content.app}
            </SizableText>
          </XStack>
        ) : null}
        <MessageFields fields={content.fields} />
      </>
    );
  }
  // A longer one scrolls in the card, under its edge, with the bar the findings card scrolls with, so it shows there is
  // more, and fades out at an edge it goes on past. On the web a thin bar in the card's right padding (its look is the
  // web CSS's, by this testID), the words kept where they were; Android's stays, iOS's comes up for a moment. Android
  // scrolls a scroll view inside the page's only when let to.
  return (
    <YStack borderRadius="$3" bg="$bgSubdued" overflow="hidden">
      <ScrollView
        ref={scrollRef}
        testID={SignatureConfirmTestIDs.MessageConfirmMessage}
        maxHeight={MESSAGE_MAX_HEIGHT}
        mr={platformEnv.isNative ? undefined : '$1'}
        showsVerticalScrollIndicator
        persistentScrollbar
        nestedScrollEnabled
        scrollEventThrottle={16}
        onLayout={(event) => {
          metricsRef.current.viewportHeight = event.nativeEvent.layout.height;
          updateFades();
        }}
        onContentSizeChange={(_width, height) => {
          metricsRef.current.contentHeight = height;
          updateFades();
          if (platformEnv.isNative) {
            scrollRef.current?.flashScrollIndicators();
          }
        }}
        onScroll={(event) => {
          metricsRef.current.offset = event.nativeEvent.contentOffset.y;
          updateFades();
        }}
      >
        <YStack
          pl="$3.5"
          pr={platformEnv.isNative ? '$3.5' : '$1.5'}
          py="$3"
          gap="$3"
        >
          {body}
        </YStack>
      </ScrollView>
      <MessageEdgeFade edge="top" opacity={topFade} />
      <MessageEdgeFade edge="bottom" opacity={bottomFade} />
    </YStack>
  );
}

// Under what an order buys when it pays out to another address (S7.4): where it goes, said where the amount is read.
// Only once the address is known to be none of the wallet's accounts, so it never calls one of them someone else's.
function OrderPaidToNote({
  address,
  networkId,
}: {
  address: string;
  networkId: string;
}) {
  const intl = useIntl();
  const { result: ownNames } = usePromiseResult(
    () =>
      backgroundApiProxy.serviceAccount.getAccountNameFromAddress({
        networkId,
        address,
      }),
    [address, networkId],
  );
  if (!ownNames || ownNames.length) {
    return null;
  }
  return (
    <HeroAmountNote>
      {intl.formatMessage(
        { id: ETranslations.tx_confirm_order_paid_to_other__desc },
        { address: shortenComparedAddress(address) },
      )}
    </HeroAmountNote>
  );
}

// What comes back of what a line sends away, as the simulation shows less of it leaving than is signed: "Refund 0.05
// TON", with no mark of an estimate, as no amount on the page carries one.
function RefundNote({
  amount,
  asset,
}: {
  amount: string;
  asset: ISignatureConfirmPageAsset;
}) {
  const intl = useIntl();
  let symbol = '';
  if (asset.type === EParseTxComponentType.Token) {
    symbol = asset.token.info.symbol;
  } else if (asset.type === EParseTxComponentType.InternalAssets) {
    symbol = asset.symbol;
  }
  return (
    <HeroAmountNote>
      {`${intl.formatMessage({ id: ETranslations.refund__title })} ${formatHeroRefundAmount(amount)} ${symbol}`}
    </HeroAmountNote>
  );
}

// A note under a lead amount, at the amount's words: past the token's picture and the gap after it.
function HeroAmountNote({ children }: { children: ReactNode }) {
  return (
    <SizableText size="$bodyMd" color="$textSubdued" pl={52}>
      {children}
    </SizableText>
  );
}

// An address is pressed to open it large, where it is copied. One the server says can be looked up has ↗ beside it, as
// today's page does.
function AddressValue({
  address,
  networkId,
  isNavigable,
  size,
  isFlagged,
  ...props
}: Pick<
  ComponentProps<typeof SignatureConfirmAddressValue>,
  'label' | 'align' | 'lineHeight' | 'note' | 'noteGap'
> & {
  address: string;
  networkId: string;
  isNavigable?: boolean;
  size?: ISizableTextProps['size'];
  isFlagged?: boolean;
}) {
  const intl = useIntl();
  const openExplorer = useCallback(() => {
    void openExplorerAddressUrl({
      networkId,
      address,
      openInExternal: true,
    });
  }, [address, networkId]);
  const invoice = shortenLightningInvoice({ address, networkId });
  if (invoice) {
    // An invoice is too long to open large: its row shows its two ends, and a press copies the whole of it.
    return (
      <SignatureConfirmCopyValue
        {...props}
        text={address}
        copyLabel={intl.formatMessage({ id: ETranslations.global_copy })}
      >
        <AddressText
          address={invoice}
          size={size}
          align={props.align}
          isFlagged={isFlagged}
        />
      </SignatureConfirmCopyValue>
    );
  }
  return (
    <SignatureConfirmAddressValue
      {...props}
      address={address}
      onOpenExplorer={isNavigable ? openExplorer : undefined}
      isFlagged={isFlagged}
    >
      <AddressText
        address={address}
        size={size}
        align={props.align}
        isFlagged={isFlagged}
      />
    </SignatureConfirmAddressValue>
  );
}

const HERO_AMOUNT_KINDS = new Set<ISignatureConfirmPageLeadLine['kind']>([
  'asset',
  'orderSide',
  'approval',
  'approvalNft',
]);

function assetAmountText(asset: ISignatureConfirmPageAsset) {
  if (asset.type === EParseTxComponentType.NFT) {
    return cleanHeroName(
      asset.nft.metadata?.name || asset.nft.collectionName || '',
    );
  }
  if (asset.type === EParseTxComponentType.InternalAssets) {
    return `${asset.amountParsed} ${asset.symbol}`;
  }
  return `${asset.amountParsed} ${asset.token.info.symbol}`;
}

function SignatureConfirmPageBody(props: IProps) {
  const {
    model,
    kind,
    accountId,
    networkId,
    approveInfo,
    isSendNativeTokenOnly,
    nativeTokenTransferAmountToUpdate,
    renderMessage,
    renderDetails,
    renderNonce,
    renderFee,
    renderMev,
    renderNetworkNote,
    renderFromNote,
    fromSpendAddress,
    bridgeToNetworkId,
    onEditApproval,
    renderGroup,
  } = props;
  const intl = useIntl();
  const isWide = useIsConfirmWide();
  const flaggedRowRef = useConfirmFlaggedRowRef();
  // The wallet's own address opens in the browser outside the app, as the page's other addresses do.
  const openOwnAddressExplorer = useCallback(
    (address: string) => {
      void openExplorerAddressUrl({ networkId, address, openInExternal: true });
    },
    [networkId],
  );
  // Show more's line answers a tap at once; its rows can stay a moment longer, while the page scrolls back before they fold.
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isMoreShown, setIsMoreShown] = useState(false);
  const isSheetEasingHeight = useIsConfirmSheetEasingHeight();
  const lineScale = useConfirmSheetHairlineScale();
  // Opened with a tap, Show more's rows are brought into view once laid out, where the sheet can't grow to show them.
  const reveal = useConfirmSheetReveal();
  const { fold, cancel: cancelFold } = useConfirmSheetFold();
  const moreRef = useRef<TamaguiElement | null>(null);
  const moreRowsRef = useRef<TamaguiElement | null>(null);
  const isRevealPendingRef = useRef(false);
  const revealMore = useCallback(() => {
    if (!isRevealPendingRef.current) {
      return;
    }
    isRevealPendingRef.current = false;
    reveal(moreRef.current as unknown as HostInstance | null);
  }, [reveal]);
  // The transition tells it has ended before its last frame is laid out.
  const revealMoreOnceLaidOut = useCallback(() => {
    requestAnimationFrame(revealMore);
  }, [revealMore]);
  const toggleMore = useCallback(() => {
    if (isMoreOpen) {
      setIsMoreOpen(false);
      isRevealPendingRef.current = false;
      fold(
        moreRowsRef.current as unknown as HostInstance | null,
        () => setIsMoreShown(false),
        FOLDED_MORE_PB,
      );
      return;
    }
    cancelFold();
    setIsMoreOpen(true);
    if (isMoreShown) {
      // Opened again while still on their way out: they stay, and come back into view.
      reveal(moreRef.current as unknown as HostInstance | null);
      return;
    }
    isRevealPendingRef.current = true;
    setIsMoreShown(true);
  }, [cancelFold, fold, isMoreOpen, isMoreShown, reveal]);
  // Show more holds the page's own details and, on a page of several transactions, each one's by its number.
  const moreCount =
    (model?.more.length ?? 0) +
    (model?.sections ?? []).reduce(
      (count, section) => count + section.more.length,
      0,
    );
  // Folded away, Show more's rows are neither reached with Tab nor read out.
  const isFoldable = !isWide && moreCount > 0;
  useEffect(() => {
    if (isFoldable) {
      setInertOnWeb(moreRowsRef.current, !isMoreShown);
    }
  }, [isFoldable, isMoreShown]);
  // A request nobody could read has nothing to lead with: the rows start under the title.
  const heroLines = useMemo(
    () =>
      getLeadLines(model?.hero ?? []).filter(
        (line) => line.kind !== 'unreadable',
      ),
    [model?.hero],
  );
  // Several transactions: each one's lines under its number, every amount sized as one of several.
  const sectionLines = useMemo(
    () =>
      model?.sections?.map((section) =>
        getLeadLines(section.hero).filter((line) => line.kind !== 'unreadable'),
      ),
    [model?.sections],
  );
  const amountCount = (sectionLines?.flat() ?? heroLines).filter((line) =>
    HERO_AMOUNT_KINDS.has(line.kind),
  ).length;
  // An order that sells an NFT is paid for; one of tokens buys the other side (T5.9, T1.11).
  const isNftSale = heroLines.some(
    (line) =>
      line.kind === 'orderSide' &&
      line.side === 'sell' &&
      line.asset.type === EParseTxComponentType.NFT,
  );
  const [heroStep, setHeroStep] = useState(0);
  // A new lead is fitted from the largest size again within the same render, so the reset itself is never shown.
  const leadIdentity = model?.sections ?? model?.hero;
  const [fittedHero, setFittedHero] = useState(leadIdentity);
  if (fittedHero !== leadIdentity) {
    setFittedHero(leadIdentity);
    setHeroStep(0);
  }
  const heroFit = useMemo(
    () => ({
      step: heroStep,
      isSingle: amountCount === 1,
      onWrap: (step: number) =>
        setHeroStep((current) =>
          current === step
            ? Math.min(current + 1, HERO_AMOUNT_LAST_STEP)
            : current,
        ),
    }),
    [heroStep, amountCount],
  );

  // A bridge's two networks are the Network row's to show. Its leading amounts name none and carry no network mark,
  // whatever the reading of the request asks for.
  const withoutBridgeNetwork = <T extends { showNetwork: boolean }>(
    component: T,
  ): T =>
    bridgeToNetworkId ? { ...component, showNetwork: false } : component;

  const renderAsset = (
    asset: ISignatureConfirmPageAsset,
    key: string | number,
  ) => {
    if (asset.type === EParseTxComponentType.NFT) {
      return (
        // oxlint-disable-next-line react/jsx-pascal-case -- NFT is an acronym
        <Assets.NFT
          key={key}
          component={withoutBridgeNetwork(asset)}
          networkId={networkId}
          hideLabel
          isHero
        />
      );
    }
    if (asset.type === EParseTxComponentType.InternalAssets) {
      return (
        <Assets.InternalAssets
          key={key}
          component={asset}
          networkId={networkId}
          hideLabel
          isHero
          isSendNativeTokenOnly={isSendNativeTokenOnly}
          nativeTokenTransferAmountToUpdate={nativeTokenTransferAmountToUpdate}
        />
      );
    }
    return (
      <Assets.Token
        key={key}
        component={withoutBridgeNetwork(asset)}
        networkId={networkId}
        hideLabel
        isHero
        isSendNativeTokenOnly={isSendNativeTokenOnly}
        nativeTokenTransferAmountToUpdate={nativeTokenTransferAmountToUpdate}
      />
    );
  };

  const renderHero = (line: ISignatureConfirmPageLeadLine, index: number) => {
    switch (line.kind) {
      case 'asset':
        // A send of everything shows what's left after the fee, which no refund is measured against.
        if (line.refund && !nativeTokenTransferAmountToUpdate?.isMaxSend) {
          return (
            <YStack key={index} gap="$1">
              {renderAsset(line.asset, 0)}
              <RefundNote amount={line.refund} asset={line.asset} />
            </YStack>
          );
        }
        return renderAsset(line.asset, index);
      case 'orderSide': {
        // Signing an order moves nothing yet, so its amounts carry no sign: each side says what it is instead.
        let sideLabelId = ETranslations.global_sell;
        if (line.side === 'buyAtLeast') {
          sideLabelId = isNftSale
            ? ETranslations.tx_confirm_order_get_at_least__title
            : ETranslations.tx_confirm_order_buy_at_least__title;
        }
        return (
          <YStack key={index} gap="$2">
            <SizableText size="$bodyMdMedium">
              {intl.formatMessage({ id: sideLabelId })}
            </SizableText>
            {renderAsset({ ...line.asset, transferDirection: undefined }, 0)}
            {line.side === 'buyAtLeast' && line.paidTo ? (
              <OrderPaidToNote address={line.paidTo} networkId={networkId} />
            ) : null}
          </YStack>
        );
      }
      case 'approval':
        return (
          <Assets.TokenApproval
            key={index}
            component={withoutBridgeNetwork(line.approval)}
            accountId={accountId}
            networkId={networkId}
            approveInfo={approveInfo}
            editable
            hideLabel
            isHero
            onEdit={onEditApproval}
          />
        );
      case 'approvalGroup':
        // Unlimited once, then every token whole, so none is cut or tucked away.
        return (
          <YStack key={index} gap="$3">
            <XStack alignItems="baseline" flexWrap="wrap" columnGap="$2">
              <SizableText size="$heading3xl">
                {intl.formatMessage({
                  id: ETranslations.swap_page_provider_approve_amount_un_limit,
                })}
              </SizableText>
              <SizableText size="$bodyLg" color="$textSubdued">
                {intl.formatMessage(
                  { id: ETranslations.dust_sweep_token_count__desc },
                  { count: line.approvals.length },
                )}
              </SizableText>
            </XStack>
            <XStack flexWrap="wrap" rowGap="$2.5" columnGap="$4">
              {line.approvals.map((approval, approvalIndex) => (
                <XStack
                  key={approvalIndex}
                  gap="$1.5"
                  alignItems="center"
                  maxWidth="100%"
                >
                  <Token
                    size="sm"
                    tokenImageUri={approval.token.info.logoURI}
                    networkId={networkId}
                  />
                  <SizableText size="$bodyLgMedium" flexShrink={1}>
                    {approval.token.info.symbol}
                  </SizableText>
                </XStack>
              ))}
            </XStack>
          </YStack>
        );
      case 'approvalNft':
        return renderAsset(line.asset, index);
      case 'collection':
        return (
          <SizableText
            key={index}
            size="$heading3xl"
            color={line.revoke ? '$textSubdued' : '$text'}
            textDecorationLine={line.revoke ? 'line-through' : 'none'}
          >
            {line.name}
          </SizableText>
        );
      case 'revoked':
        return (
          <XStack key={index} gap="$3" alignItems="center">
            {line.asset.type === EParseTxComponentType.Token ? (
              <Token
                size="lg"
                tokenImageUri={line.asset.token.info.logoURI}
                networkId={networkId}
              />
            ) : null}
            {/* An NFT shows its picture, as its approval does. */}
            {line.asset.type === EParseTxComponentType.NFT ? (
              <Token
                size="lg"
                isNFT
                borderRadius="$2"
                tokenImageUri={line.asset.nft.metadata?.image ?? ''}
                networkId={line.asset.nft.networkId ?? networkId}
              />
            ) : null}
            <SizableText
              size="$heading3xl"
              color="$textSubdued"
              textDecorationLine="line-through"
            >
              {line.asset.type === EParseTxComponentType.Token
                ? line.asset.token.info.symbol
                : assetAmountText(line.asset)}
            </SizableText>
          </XStack>
        );
      case 'cancelled':
        // The pending send a cancel stops: its amount struck through, and where it was going.
        return (
          <YStack key={index} gap="$1">
            <XStack gap="$3" alignItems="center">
              {line.asset.type === EParseTxComponentType.Token ? (
                <Token
                  size="lg"
                  tokenImageUri={line.asset.token.info.logoURI}
                  networkId={networkId}
                />
              ) : null}
              <SizableText
                flexShrink={1}
                size="$heading3xl"
                color="$textSubdued"
                textDecorationLine="line-through"
              >
                {`−${assetAmountText(line.asset)}`}
              </SizableText>
            </XStack>
            {/* At the amount's words, past the token's picture and the gap after it. */}
            <SizableText
              size="$bodyMd"
              color="$textSubdued"
              pl={line.asset.type === EParseTxComponentType.Token ? 52 : 0}
            >
              {intl.formatMessage(
                { id: ETranslations.tx_confirm_cancel_pending_send__desc },
                {
                  // In the address face, as the page's other addresses: the text face draws 0x as 0× on iOS.
                  address: (
                    <SizableText
                      key="address"
                      size="$bodyMd"
                      color="$textSubdued"
                      fontFamily="$monoRegular"
                    >
                      {line.to.length > 12
                        ? `${line.to.slice(0, 6)}…${line.to.slice(-4)}`
                        : line.to}
                    </SizableText>
                  ),
                },
              )}
            </SizableText>
          </YStack>
        );
      case 'account':
        if (line.role === 'multisig') {
          const accountTitle = intl.formatMessage({
            id: ETranslations.tx_confirm_multisig_account__title,
          });
          // The account it signs for leads by what it is, its address in full under it (T5.12): which account it is can
          // only be told by the address.
          return (
            <YStack key={index} gap="$1">
              <XStack gap="$3" alignItems="center">
                <YStack
                  width={40}
                  height={40}
                  borderRadius="$full"
                  bg="$bgStrong"
                  alignItems="center"
                  justifyContent="center"
                >
                  <Icon
                    name="PeopleTogetherOutline"
                    size="$5"
                    color="$iconSubdued"
                  />
                </YStack>
                <SizableText flexShrink={1} size="$heading3xl">
                  {accountTitle}
                </SizableText>
              </XStack>
              {/* At the title's words, past the icon and the gap after it. */}
              <YStack pl={52}>
                <AddressValue
                  label={accountTitle}
                  address={line.address}
                  networkId={networkId}
                  isNavigable={line.isNavigable}
                  isFlagged={isFlaggedAddress(line)}
                  align="left"
                  noteGap="$2"
                  note={
                    <SignatureConfirmTags
                      tags={line.tags}
                      align="flex-start"
                      local={{ accountId, networkId, address: line.address }}
                    />
                  }
                />
              </YStack>
            </YStack>
          );
        }
        {
          const ownerLabel = intl.formatMessage({
            id: ETranslations.tx_confirm_new_owner__title,
          });
          // Named above its address, so the address reads as who gets the contract (T5.14).
          return (
            <YStack key={index} gap="$2">
              <SizableText size="$bodyMdMedium">{ownerLabel}</SizableText>
              <AddressValue
                label={ownerLabel}
                address={line.address}
                networkId={networkId}
                isNavigable={line.isNavigable}
                isFlagged={isFlaggedAddress(line)}
                size="$headingXl"
                lineHeight={28}
                align="left"
                noteGap="$2"
                note={
                  <SignatureConfirmTags
                    tags={line.tags}
                    align="flex-start"
                    local={{ accountId, networkId, address: line.address }}
                  />
                }
              />
            </YStack>
          );
        }
      case 'text':
        return (
          <SizableText key={index} size="$headingLg">
            {line.value}
          </SizableText>
        );
      case 'message':
        return <YStack key={index}>{renderMessage?.()}</YStack>;
      default:
        return null;
    }
  };

  const addressLabel = (
    row: Extract<ISignatureConfirmPageRow, { kind: 'address' }>,
  ) => {
    switch (row.role) {
      case 'recipient':
        return intl.formatMessage({
          id:
            kind === 'message'
              ? ETranslations.global_recipient
              : ETranslations.global_to,
        });
      case 'spender':
        return intl.formatMessage({ id: ETranslations.sig_approve_to_label });
      case 'revokeFrom':
        return intl.formatMessage({ id: ETranslations.sig_revoke_from_label });
      case 'contract':
        return intl.formatMessage({
          id: ETranslations.sig_interact_contract_label,
        });
      default:
        return row.label || intl.formatMessage({ id: ETranslations.global_to });
    }
  };

  const renderRow = (row: ISignatureConfirmPageRow, index: number) => {
    switch (row.kind) {
      case 'network':
        return (
          <YStack key={index}>
            <Row
              label={intl.formatMessage({ id: ETranslations.global_network })}
            >
              {bridgeToNetworkId ? (
                <NetworkRouteValue
                  fromNetworkId={row.networkId}
                  toNetworkId={bridgeToNetworkId}
                />
              ) : (
                <NetworkValue networkId={row.networkId} />
              )}
            </Row>
            {renderNetworkNote?.()}
          </YStack>
        );
      case 'from':
        return (
          <YStack key={index}>
            <Row label={intl.formatMessage({ id: ETranslations.global_from })}>
              <SignatureConfirmAccountValue
                accountId={accountId}
                networkId={networkId}
                label={intl.formatMessage({ id: ETranslations.global_from })}
                spendAddress={fromSpendAddress}
                onOpenExplorer={openOwnAddressExplorer}
              />
            </Row>
            {renderFromNote?.()}
          </YStack>
        );
      case 'rent':
        return (
          <Row
            key={index}
            label={intl.formatMessage({
              id: ETranslations.sig_account_rent_label,
            })}
          >
            <SignatureConfirmValueText>
              {`${row.amount} ${row.symbol}`}
            </SignatureConfirmValueText>
          </Row>
        );
      case 'refundableFee':
        return (
          <Row
            key={index}
            label={intl.formatMessage({
              id: ETranslations.defi_refundable_fee,
            })}
          >
            <SignatureConfirmValueText>
              {`${row.amount} ${row.symbol}`}
            </SignatureConfirmValueText>
          </Row>
        );
      case 'address': {
        const isRisk = row.tags.some(({ tone }) => tone === 'risk');
        const label = addressLabel(row);
        // Where a bridge is received is on another network: its explorer and the names it is known by are that
        // network's, as today's page reads them.
        const rowNetworkId = row.networkId || networkId;
        return (
          <YStack key={index} ref={isRisk ? flaggedRowRef : undefined}>
            <Row label={label} alignTop isValueWhole>
              <AddressValue
                label={label}
                address={row.address}
                networkId={rowNetworkId}
                isNavigable={row.isNavigable}
                isFlagged={isFlaggedAddress(row)}
                note={
                  <SignatureConfirmTags
                    tags={row.tags}
                    local={{
                      accountId,
                      networkId: rowNetworkId,
                      address: row.address,
                    }}
                  />
                }
              />
            </Row>
          </YStack>
        );
      }
      case 'time': {
        const time = row.role === 'other' ? undefined : TIME_ROWS[row.role];
        return (
          <Row
            key={index}
            label={time ? intl.formatMessage({ id: time.labelId }) : row.label}
          >
            <SignatureConfirmValueText>
              {time
                ? formatSignatureTimeAsDate({
                    value: row.value,
                    intl,
                    neverId: time.neverId,
                  })
                : formatSignatureDateTime({ component: row, intl })}
            </SignatureConfirmValueText>
          </Row>
        );
      }
      case 'tokenId':
        return (
          <Row
            key={index}
            label={intl.formatMessage({ id: ETranslations.nft_token_id })}
          >
            <SignatureConfirmValueText>{row.value}</SignatureConfirmValueText>
          </Row>
        );
      case 'operation': {
        const wordId = OPERATION_WORDS.get(row.value);
        return (
          <Row
            key={index}
            label={
              row.label ||
              intl.formatMessage({
                id: ETranslations.tx_confirm_operation__title,
              })
            }
          >
            {CONTRACT_FUNCTION_NAME.test(row.value) ? (
              <SizableText size="$bodyMd" fontFamily="$monoRegular">
                {row.value}
              </SizableText>
            ) : (
              <SignatureConfirmValueText>
                {wordId ? intl.formatMessage({ id: wordId }) : row.value}
              </SignatureConfirmValueText>
            )}
          </Row>
        );
      }
      case 'fee':
        return <YStack key={index}>{renderFee?.()}</YStack>;
      case 'mev':
        return <YStack key={index}>{renderMev?.()}</YStack>;
      case 'data':
        return <YStack key={index}>{renderDetails?.()}</YStack>;
      case 'nonce':
        return <YStack key={index}>{renderNonce?.()}</YStack>;
      case 'message':
        return <YStack key={index}>{renderDetails?.()}</YStack>;
      case 'nativeValue':
        return (
          <Row
            key={index}
            label={intl.formatMessage({ id: ETranslations.global_value })}
          >
            <NativeAmountValue networkId={networkId} value={row.value} />
          </Row>
        );
      default:
        return null;
    }
  };

  // The skeleton keeps the page's own places (S1.1): a token and its amount, then two rows, the second where the fee
  // will be, so the fee's row is the same one before and after the request is read.
  let hero: ReactNode = null;
  // In the desktop modal, the line under the amount has 24 on each side; the first row brings 12 of its own.
  const heroPb = isWide ? '$6' : '$4';
  const rowsPt = isWide ? '$3' : '$1';
  const sectionCaption = (
    section: NonNullable<ISignatureConfirmPageModel['sections']>[number],
    index: number,
  ) =>
    `${intl.formatMessage(
      { id: ETranslations.batch_psbt_transaction_number__title },
      { number: index + 1 },
    )} · ${getSignatureConfirmPageTitle({
      intl,
      title: section.title,
      fallback: '',
    })}`;
  // Show more's rows: each transaction's details under its number, then what is the page's once for them all.
  const renderMoreRows = () => (
    <>
      {model?.sections?.map((section, index) =>
        section.more.length ? (
          <YStack key={`section-${index}`}>
            <SizableText size="$bodyMd" color="$textSubdued" pt="$2">
              {sectionCaption(section, index)}
            </SizableText>
            {section.more.map(renderRow)}
          </YStack>
        ) : null,
      )}
      {model?.more.map(renderRow)}
    </>
  );
  const renderLeadGroup = (lines: ISignatureConfirmPageLeadLine[]) => {
    // One going out and one coming in read as one swap, the arrow leading from the first to the second (T1.1, T5.7);
    // two going out stack as they are (T2.11).
    const [paid, got] = lines;
    const isSwapPair =
      lines.length === 2 &&
      paid.kind === 'asset' &&
      got.kind === 'asset' &&
      paid.asset.transferDirection === ETransferDirection.Out &&
      got.asset.transferDirection === ETransferDirection.In;
    if (isSwapPair) {
      return (
        <YStack>
          {renderHero(paid, 0)}
          <SwapArrow />
          {renderHero(got, 1)}
        </YStack>
      );
    }
    // An order's two sides are each a label over its amount, so they stand further apart than plain lines.
    return (
      <YStack
        gap={lines.some((line) => line.kind === 'orderSide') ? '$6' : '$3'}
      >
        {lines.map(renderHero)}
      </YStack>
    );
  };
  if (!model) {
    hero = (
      <XStack gap="$3" alignItems="center" pb={heroPb}>
        <Skeleton width={40} height={40} radius="round" />
        <Skeleton width={160} height={24} radius={8} />
      </XStack>
    );
  } else if (model.sections && sectionLines) {
    hero = (
      <HeroAmountFitContext.Provider value={heroFit}>
        <YStack gap="$5" pb={heroPb}>
          {model.sections.map((section, index) => (
            <YStack key={index}>
              <YStack gap="$2">
                {/* Its number and what it does, as the device's prompt counts them (T2.10). */}
                <SizableText size="$bodyMd" color="$textSubdued">
                  {sectionCaption(section, index)}
                </SizableText>
                {sectionLines[index]?.length ? (
                  renderLeadGroup(sectionLines[index])
                ) : (
                  <SizableText size="$bodyLg" color="$textSubdued">
                    {intl.formatMessage({
                      id: ETranslations.tx_confirm_no_asset_changes__title,
                    })}
                  </SizableText>
                )}
              </YStack>
              {/* Its own rows under what it moves, in one page's order: who gets it, then the contract it calls. */}
              {section.rows.length ? (
                <YStack pt="$1">{section.rows.map(renderRow)}</YStack>
              ) : null}
            </YStack>
          ))}
        </YStack>
      </HeroAmountFitContext.Provider>
    );
  } else if (heroLines.length) {
    hero = (
      <HeroAmountFitContext.Provider value={heroFit}>
        <YStack pb={heroPb}>{renderLeadGroup(heroLines)}</YStack>
      </HeroAmountFitContext.Provider>
    );
  } else if (model.hero.some((line) => line.kind === 'unreadable')) {
    // Nothing the request moves could be read: the page says so where the result goes (result card 4), quietly, as a
    // batch's section does, so it never reads above the page's title.
    hero = (
      <YStack pb={heroPb}>
        <SizableText size="$bodyLg" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.tx_confirm_no_asset_changes__title,
          })}
        </SizableText>
      </YStack>
    );
  }
  const rows = model
    ? model.rows.map(renderRow)
    : [
        <SignatureConfirmSkeletonRow key={0} labelWidth={56} valueWidth={96} />,
        kind === 'transaction' && renderFee ? (
          <YStack key={1}>{renderFee()}</YStack>
        ) : (
          <SignatureConfirmSkeletonRow
            key={1}
            labelWidth={80}
            valueWidth={120}
          />
        ),
      ];
  // Show more comes with what it folds: the skeleton has none, so a page with nothing to fold never shows one that then
  // goes away; one that has it grows the line once read (C1.5).
  let more: ReactNode = null;
  if (model && moreCount && isWide) {
    more = (
      // In the desktop modal the details always show, every request keeping them in one place: under a line of their
      // own, as far from it on each side as rows are from each other. A long page scrolls under its fixed button.
      <YStack mt="$3" pt="$3" {...CONFIRM_WIDE_LINE}>
        {renderMoreRows()}
      </YStack>
    );
  } else if (model && moreCount) {
    const moreRows = renderMoreRows();
    more = (
      <YStack ref={moreRef} mt="$1" pb={isMoreShown ? 0 : FOLDED_MORE_PB}>
        <SignatureConfirmMoreToggle
          isOpen={isMoreOpen}
          onPress={toggleMore}
          isFlush
          lineScale={lineScale}
        />
        {isSheetEasingHeight ? (
          // The sheet's own easing opens them; the rows stay mounted, so what they load is there when they show. They report
          // their layout while hidden too: React Native skips a layout that matches the last one it reported, so showing
          // them again would otherwise go unnoticed and the page would not scroll them into view.
          <YStack
            ref={moreRowsRef}
            pt="$1"
            display={isMoreShown ? 'flex' : 'none'}
            onLayout={revealMore}
          >
            {moreRows}
          </YStack>
        ) : (
          // The transition clips what it opens, and a row's hover reaches a little past its words: the clip reaches as
          // far, the rows keeping their place.
          <YStack mx="$-2">
            <HeightTransition
              hide={!isMoreShown}
              onHeightDidAnimate={revealMoreOnceLaidOut}
            >
              <YStack
                ref={moreRowsRef}
                pt="$1"
                px="$2"
                aria-hidden={!isMoreShown}
              >
                {moreRows}
              </YStack>
            </HeightTransition>
          </YStack>
        )}
      </YStack>
    );
  }

  const renderRecipientAddress = (
    recipient: ISignatureConfirmPageModel['recipients'][number],
  ) => (
    <AddressValue
      label={intl.formatMessage({ id: ETranslations.global_to })}
      address={recipient.address}
      networkId={networkId}
      isNavigable={recipient.isNavigable}
      isFlagged={isFlaggedAddress(recipient)}
      align="left"
      note={
        <SignatureConfirmTags
          tags={recipient.tags}
          align="flex-start"
          local={{ accountId, networkId, address: recipient.address }}
        />
      }
    />
  );
  let recipientsBlock: ReactNode = null;
  if (model?.recipients.length && isWide) {
    // In the desktop modal the recipients are rows like the others: To at the labels' column, each address at the
    // values' column and what it gets at the row's end, so the amounts line up to compare.
    recipientsBlock = (
      <YStack>
        {model.recipients.map((recipient, index) => (
          <Row
            key={index}
            label={
              index === 0
                ? intl.formatMessage({ id: ETranslations.global_to })
                : ''
            }
            alignTop
          >
            <XStack
              alignSelf="stretch"
              justifyContent="space-between"
              alignItems="flex-start"
              gap="$4"
            >
              <YStack flexShrink={1}>
                {renderRecipientAddress(recipient)}
              </YStack>
              {recipient.asset ? (
                <SignatureConfirmValueText textAlign="right" flexShrink={0}>
                  {assetAmountText(recipient.asset)}
                </SignatureConfirmValueText>
              ) : null}
            </XStack>
          </Row>
        ))}
      </YStack>
    );
  } else if (model?.recipients.length) {
    recipientsBlock = (
      <YStack pt="$2">
        {/* Labelled as the rows above it are. */}
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.global_to })}
        </SizableText>
        {model.recipients.map((recipient, index) => (
          <XStack
            key={index}
            py="$3"
            gap="$4"
            justifyContent="space-between"
            alignItems="flex-start"
          >
            <YStack flexShrink={1}>{renderRecipientAddress(recipient)}</YStack>
            {recipient.asset ? (
              <SizableText size="$bodyMd" flexShrink={0}>
                {assetAmountText(recipient.asset)}
              </SizableText>
            ) : null}
          </XStack>
        ))}
      </YStack>
    );
  }

  // Each group of rows starts under a line: in the desktop modal the line the details keep, on a phone a hairline.
  const groupLine = isWide
    ? CONFIRM_WIDE_LINE
    : ({
        borderTopWidth: CONFIRM_HAIRLINE_WIDTH,
        borderTopColor: '$borderSubdued',
      } as const);
  return (
    <SignatureConfirmLabelColumn isEnabled={isWide}>
      <YStack>
        {hero}
        <YStack {...groupLine} pt={rowsPt}>
          {rows}
        </YStack>
        {recipientsBlock}
        {model && renderGroup ? (
          <YStack {...groupLine} mt="$1" pt={rowsPt}>
            {renderGroup()}
          </YStack>
        ) : null}
        {more}
      </YStack>
    </SignatureConfirmLabelColumn>
  );
}

export { SignatureConfirmPageBody };
