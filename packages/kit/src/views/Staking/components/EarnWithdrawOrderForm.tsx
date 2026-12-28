import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  Empty,
  type IScrollViewRef,
  Icon,
  NumberSizeableText,
  ScrollView,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import {
  EEarnLabels,
  type IClaimableListItem,
  type IEarnTokenInfo,
  type IEarnUtmParams,
  type IProtocolInfo,
} from '@onekeyhq/shared/types/staking';
import type { IToken } from '@onekeyhq/shared/types/token';

import { estimatedDateLabel } from '../../Earn/utils/earnActivationLabel';
import { useUniversalWithdraw } from '../hooks/useUniversalHooks';

import { EarnWithdrawForm } from './EarnProtocolForms/Withdraw';
import { isWithdrawOrderAvailable } from './EarnWithdrawOrderForm.utils';
import { EARN_PHONE_SMALL_BUTTON_HIT_SLOP } from './UniversalWithdraw/phone/EarnWithdrawPhoneLayout';

// Four stakes and half of the next: the cut row says the list goes on, and
// what the picked stake brings, its fee and the button stay in view under it
// however many stakes there are (OK-69217, OK-69810)
export const WITHDRAW_ORDERS_MAX_HEIGHT = 340;
// The picked row, as the page marks it
const PICKED_ORDER_SELECTOR = '[role="radio"][aria-checked="true"]';

type IOrderSpan = { top: number; height: number };

/**
 * The list scrolls within its own height, and the picked stake is brought
 * into it by the least scroll: the first that can leave may stand under
 * stakes that can't, and a press on the cut row slides it in whole. Only a
 * pick moves the list: scrolled by hand, it stays where it was put.
 *
 * On the web the row is measured in the page as the pick changes, as Swap's
 * provider list is. Tamagui's onLayout there reports every row again while
 * the list scrolls, and a reveal that followed it pulled the list back to the
 * pick. Native keeps the rows' own layout, which changes only when they do.
 */
function useRevealPickedOrder(pickedId: string | undefined) {
  const listRef = useRef<IScrollViewRef | null>(null);
  const pressedIdRef = useRef<string | undefined>(undefined);
  const viewRef = useRef<IOrderSpan>({ top: 0, height: 0 });
  const rowsRef = useRef(new Map<string, IOrderSpan>());
  // The pick made before its row and the list could be measured
  const waitingIdRef = useRef<string | undefined>(undefined);

  const reveal = useCallback((id: string, animated: boolean) => {
    const list = listRef.current;
    let view: IOrderSpan | undefined;
    let row: IOrderSpan | undefined;
    if (platformEnv.isNative) {
      view = viewRef.current.height > 0 ? viewRef.current : undefined;
      row = rowsRef.current.get(id);
    } else {
      const node: unknown = list?.getScrollableNode();
      const picked =
        node instanceof HTMLElement
          ? node.querySelector<HTMLElement>(PICKED_ORDER_SELECTOR)
          : null;
      const box = node instanceof HTMLElement && node.getBoundingClientRect();
      if (node instanceof HTMLElement && picked && box && box.height > 0) {
        const card = picked.getBoundingClientRect();
        // The window opens scaled down: the rects are in screen px, the
        // scroll in the list's own
        const scale =
          node.offsetHeight > 0 ? box.height / node.offsetHeight : 1;
        view = { top: node.scrollTop, height: box.height / scale };
        row = {
          top: node.scrollTop + (card.top - box.top) / scale,
          height: card.height / scale,
        };
      }
    }
    if (!list || !view || !row) {
      waitingIdRef.current = id;
      return;
    }
    waitingIdRef.current = undefined;
    let y: number | undefined;
    if (row.top < view.top) {
      y = row.top;
    } else if (row.top + row.height > view.top + view.height) {
      y = row.top + row.height - view.height;
    }
    if (y === undefined || Math.abs(y - view.top) < 1) return;
    viewRef.current.top = y;
    list.scrollTo({ y, animated });
  }, []);

  useEffect(() => {
    if (!pickedId) return;
    // Only a press moves the list in view of the user; the first pick, and
    // one a reload moved, are in place as the list shows
    reveal(pickedId, pressedIdRef.current === pickedId);
    pressedIdRef.current = undefined;
  }, [pickedId, reveal]);

  const onListLayout = useCallback(
    (event: { nativeEvent: { layout: { height: number } } }) => {
      viewRef.current.height = event.nativeEvent.layout.height;
      if (waitingIdRef.current) reveal(waitingIdRef.current, false);
    },
    [reveal],
  );
  const onListScroll = useCallback(
    (event: { nativeEvent: { contentOffset: { y: number } } }) => {
      viewRef.current.top = event.nativeEvent.contentOffset.y;
    },
    [],
  );
  const onRowLayout = useCallback(
    (id: string, top: number, height: number) => {
      rowsRef.current.set(id, { top, height });
      if (waitingIdRef.current === id) reveal(id, false);
    },
    [reveal],
  );
  const markPressed = useCallback((id: string) => {
    pressedIdRef.current = id;
  }, []);
  // A list that mounts again (a reload, or terms that came late moving it)
  // stands at its top with its rows not laid out yet: what was measured was
  // the last one's, and the pick is brought into it as into the first, once.
  // The same list is given again as it renders, and kept while none shows
  const setListRef = useCallback(
    (list: IScrollViewRef | null) => {
      if (!list || list === listRef.current) return;
      listRef.current = list;
      viewRef.current = { top: 0, height: 0 };
      rowsRef.current.clear();
      waitingIdRef.current = pickedId;
    },
    [pickedId],
  );

  return {
    setListRef,
    onListLayout,
    onListScroll,
    onRowLayout: platformEnv.isNative ? onRowLayout : undefined,
    markPressed,
  };
}

type IEarnWithdrawFormProps = ComponentProps<typeof EarnWithdrawForm>;
type IWithdrawConfirm = NonNullable<IEarnWithdrawFormProps['onConfirm']>;

export type IEarnWithdrawOrderDone = {
  amount: string;
  claimableAt?: number;
};

// "Est. 2 Dec", as the positions list labels an activating stake; kept here
// because EarnActivationReveal pulls in the reanimated runtime. A server date
// that is not in ms (B3) gives no day
function WithdrawOrderRow({
  item,
  token,
  networkLogoURI,
  currency,
  picked,
  onPick,
  onLayout,
}: {
  item: IClaimableListItem;
  token: IToken;
  networkLogoURI?: string;
  currency: string;
  picked: boolean;
  onPick: (id: string) => void;
  onLayout?: (id: string, top: number, height: number) => void;
}) {
  const intl = useIntl();
  const available = isWithdrawOrderAvailable(item);
  const activatesAt = item.extra?.activatesAt;
  // A stake still activating keeps its full look, with the day it starts
  // earning where the pick's check would be (D398)
  const waitingLabel =
    activatesAt === undefined
      ? undefined
      : (estimatedDateLabel(intl, activatesAt) ??
        intl.formatMessage({ id: ETranslations.earn_pending_activation }));
  return (
    <XStack
      testID="earn-withdraw-order-row"
      role="radio"
      aria-checked={picked}
      aria-disabled={!available}
      minHeight={64}
      px="$4"
      py="$3"
      gap="$3"
      ai="center"
      borderRadius="$3"
      borderCurve="continuous"
      bg={picked ? '$bgActive' : '$bgSubdued'}
      opacity={!available && activatesAt === undefined ? 0.5 : 1}
      cursor={available ? 'pointer' : 'not-allowed'}
      userSelect="none"
      hoverStyle={available && !picked ? { bg: '$bgHover' } : undefined}
      onPress={available ? () => onPick(item.id) : undefined}
      onLayout={
        onLayout
          ? (event) => {
              const { y, height } = event.nativeEvent.layout;
              onLayout(item.id, y, height);
            }
          : undefined
      }
    >
      <Token
        size="md"
        tokenImageUri={token.logoURI}
        networkImageUri={networkLogoURI}
      />
      <YStack flex={1} minWidth={0}>
        <NumberSizeableText
          size="$bodyLgMedium"
          formatter="balance"
          formatterOptions={{ tokenSymbol: token.symbol }}
          numberOfLines={1}
        >
          {item.amount}
        </NumberSizeableText>
        {item.fiatValue ? (
          <NumberSizeableText
            size="$bodyMd"
            color="$textSubdued"
            formatter="value"
            formatterOptions={{ currency }}
          >
            {item.fiatValue}
          </NumberSizeableText>
        ) : null}
      </YStack>
      {item.extra?.badge ? (
        <Badge badgeType={item.extra.badge.badgeType}>
          <Badge.Text>{item.extra.badge.tag}</Badge.Text>
        </Badge>
      ) : null}
      {item.isPending ? (
        <Badge badgeType="info">
          {intl.formatMessage({ id: ETranslations.global_pending })}
        </Badge>
      ) : null}
      {waitingLabel ? (
        <SizableText size="$bodyMd" color="$textSubdued" flexShrink={0}>
          {waitingLabel}
        </SizableText>
      ) : null}
      {picked ? (
        <Icon name="CheckRadioSolid" size="$5" color="$iconSuccess" />
      ) : null}
    </XStack>
  );
}

const WithdrawOrderRowsSkeleton = () => (
  <YStack gap="$2" testID="earn-withdraw-orders-loading">
    <Skeleton h={64} w="100%" borderRadius="$3" />
    <Skeleton h={64} w="100%" borderRadius="$3" />
  </YStack>
);

/**
 * The withdraw side of a provider that withdraws per stake: its stakes, one
 * row each with the first that can leave picked, then the withdraw form for
 * the picked stake (its identity, its amount) with the form's own rows and
 * button (STAKE-03, D397, D378).
 */
export function EarnWithdrawOrderForm({
  accountId,
  networkId,
  protocolInfo,
  tokenInfo,
  isDisabled,
  isInModalContext,
  offerSwitch,
  beforeFooter,
  footerActionOverride,
  showApyDetail,
  actionLabel,
  utm,
  onDone,
}: {
  accountId: string;
  networkId: string;
  protocolInfo: IProtocolInfo;
  tokenInfo: IEarnTokenInfo;
  isDisabled?: boolean;
  isInModalContext?: boolean;
  offerSwitch?: ReactNode;
  beforeFooter?: ReactElement | null;
  footerActionOverride?: IEarnWithdrawFormProps['footerActionOverride'];
  showApyDetail?: boolean;
  actionLabel?: string;
  // Where the user came from, sent with the withdrawal as the other forms do
  utm?: IEarnUtmParams;
  onDone?: (done: IEarnWithdrawOrderDone) => void;
}) {
  const intl = useIntl();
  const [
    {
      currencyInfo: { symbol: currency },
    },
  ] = useSettingsPersistAtom();
  const provider = protocolInfo.provider;
  const symbol = tokenInfo.token.symbol;
  const vault = protocolInfo.vault;
  const token = tokenInfo.token as IToken;

  const {
    result: list,
    isLoading,
    run: reloadList,
  } = usePromiseResult(
    () =>
      backgroundApiProxy.serviceStaking.getWithdrawList({
        networkId,
        accountId,
        symbol,
        provider,
        vault,
      }),
    [networkId, accountId, symbol, provider, vault],
    {
      watchLoading: true,
      undefinedResultIfReRun: true,
      undefinedResultIfError: true,
    },
  );
  // A stake that may leave in part opens with its whole amount to change, as
  // the order's own page did
  const { result: stakingConfig } = usePromiseResult(
    () =>
      backgroundApiProxy.serviceStaking.getStakingConfigs({
        networkId,
        symbol,
        provider,
      }),
    [networkId, symbol, provider],
    { undefinedResultIfError: true },
  );
  const allowPartialWithdraw = Boolean(stakingConfig?.allowPartialWithdraw);

  const items = list?.items;
  const [pickedId, setPickedId] = useState<string>();
  // A reload that drops the picked stake falls back to the first that can
  // leave
  const picked = useMemo(
    () =>
      items?.find(
        (item) => item.id === pickedId && isWithdrawOrderAvailable(item),
      ) ?? items?.find(isWithdrawOrderAvailable),
    [items, pickedId],
  );
  const hasUnavailable = Boolean(
    items?.some((item) => !isWithdrawOrderAvailable(item)),
  );
  const pickedIdentity = picked?.id;

  const { setListRef, onListLayout, onListScroll, onRowLayout, markPressed } =
    useRevealPickedOrder(pickedIdentity);
  // The withdrawal being prepared, until its confirmation opens. It is for
  // the stake it was pressed for: another stake picked meanwhile ends it
  // there, so its confirmation never opens over the stake now picked
  const preparingWithdrawRef = useRef<AbortController | null>(null);
  const handlePick = useCallback(
    (id: string) => {
      if (id !== pickedIdentity) preparingWithdrawRef.current?.abort();
      markPressed(id);
      setPickedId(id);
    },
    [markPressed, pickedIdentity],
  );

  const withdrawApprove = protocolInfo.withdrawApprove;
  const withdrawApproveToken = useMemo<IToken | undefined>(() => {
    if (!withdrawApprove?.tokenAddress) {
      return undefined;
    }
    return {
      ...token,
      address: withdrawApprove.tokenAddress,
      isNative: false,
      ...(withdrawApprove.inputToken && {
        symbol: withdrawApprove.inputToken.symbol,
        displaySymbol: undefined,
        name: withdrawApprove.inputToken.symbol,
        logoURI: withdrawApprove.inputToken.logoURI ?? '',
        decimals: protocolInfo.protocolInputDecimals ?? token.decimals,
      }),
    };
  }, [protocolInfo.protocolInputDecimals, token, withdrawApprove]);
  const withdrawApproveSpender = withdrawApprove?.approveTarget;
  const { result: withdrawAllowance } = usePromiseResult(
    async () => {
      if (!withdrawApproveToken?.address || !withdrawApproveSpender) {
        return undefined;
      }
      return backgroundApiProxy.serviceStaking.fetchTokenAllowance({
        accountId,
        networkId,
        spenderAddress: withdrawApproveSpender,
        tokenAddress: withdrawApproveToken.address,
      });
    },
    [
      accountId,
      networkId,
      withdrawApproveSpender,
      withdrawApproveToken?.address,
    ],
    { watchLoading: true, undefinedResultIfReRun: true },
  );

  const handleWithdraw = useUniversalWithdraw({ accountId, networkId });
  const withdrawAbortRef = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      withdrawAbortRef.current?.abort();
    },
    [],
  );
  const onConfirm = useCallback<IWithdrawConfirm>(
    async ({
      amount,
      withdrawAll,
      signature,
      message,
      isTaskIntentCurrent,
      effectiveApy,
      withdrawType,
      isActionCurrent,
      isSendCurrent,
      isResultCurrent,
      taskAccountAddress,
      workflowHandoff,
    }) => {
      // Nothing was started without a stake to take it from
      if (!pickedIdentity) return false;
      withdrawAbortRef.current?.abort();
      const abortController = new AbortController();
      withdrawAbortRef.current = abortController;
      preparingWithdrawRef.current = abortController;
      try {
        return await handleWithdraw({
          amount,
          identity: pickedIdentity,
          protocolVault: earnUtils.shouldSendEarnProtocolVault({
            providerName: provider,
          })
            ? vault
            : undefined,
          symbol,
          provider,
          stakingInfo: {
            label: EEarnLabels.Withdraw,
            protocol: earnUtils.getEarnProviderName({ providerName: provider }),
            protocolLogoURI: protocolInfo.providerDetail.logoURI,
            tags: [protocolInfo.stakeTag || ''],
          },
          withdrawAll,
          effectiveApy,
          utm,
          // Stakefish: signature and message for withdraw all
          withdrawSignature: signature,
          withdrawMessage: message,
          isTaskIntentCurrent,
          withdrawType,
          signal: abortController.signal,
          isActionCurrent,
          isSendCurrent,
          isResultCurrent,
          taskAccountAddress:
            taskAccountAddress ??
            (protocolInfo.earnAccount?.accountId === accountId &&
            protocolInfo.earnAccount.networkId === networkId
              ? protocolInfo.earnAccount.accountAddress
              : undefined),
          workflowHandoff,
          onSuccess: (_txs, result) => {
            void reloadList();
            onDone?.({ amount, claimableAt: result?.claimableAt });
          },
        });
      } finally {
        if (preparingWithdrawRef.current === abortController) {
          preparingWithdrawRef.current = null;
        }
      }
    },
    [
      accountId,
      handleWithdraw,
      networkId,
      onDone,
      pickedIdentity,
      protocolInfo.earnAccount,
      protocolInfo.providerDetail.logoURI,
      protocolInfo.stakeTag,
      provider,
      reloadList,
      symbol,
      utm,
      vault,
    ],
  );

  const listLoading = list === undefined && isLoading !== false;
  const listError = list === undefined && isLoading === false;
  let rows: ReactNode = null;
  if (listLoading) {
    rows = <WithdrawOrderRowsSkeleton />;
  } else if (listError) {
    rows = (
      <XStack ai="center" jc="space-between" gap="$3">
        <SizableText size="$bodyMd" flex={1}>
          {intl.formatMessage({ id: ETranslations.global_an_error_occurred })}
        </SizableText>
        <Button
          testID="earn-withdraw-orders-retry"
          size="small"
          // Native lists the stakes only in the phone's withdraw sheet
          hitSlop={EARN_PHONE_SMALL_BUTTON_HIT_SLOP}
          onPress={() => {
            void reloadList();
          }}
        >
          {intl.formatMessage({ id: ETranslations.global_retry })}
        </Button>
      </XStack>
    );
  } else if (list && list.items.length === 0) {
    rows = (
      <Empty
        icon="ClockTimeHistoryOutline"
        title={intl.formatMessage({ id: ETranslations.earn_no_orders })}
        description={intl.formatMessage({
          id: ETranslations.earn_no_orders_desc,
        })}
      />
    );
  } else if (list) {
    rows = (
      <YStack gap="$2">
        <ScrollView
          ref={setListRef}
          testID="earn-withdraw-orders-scroll"
          maxHeight={WITHDRAW_ORDERS_MAX_HEIGHT}
          // The form's own body scrolls around it
          nestedScrollEnabled
          onLayout={onListLayout}
          onScroll={onListScroll}
        >
          <YStack gap="$2" role="radiogroup" testID="earn-withdraw-orders">
            {list.items.map((item) => (
              <WithdrawOrderRow
                key={item.id}
                item={item}
                token={list.token}
                networkLogoURI={list.network?.logoURI}
                currency={currency}
                picked={item.id === picked?.id}
                onPick={handlePick}
                onLayout={onRowLayout}
              />
            ))}
          </YStack>
        </ScrollView>
        {hasUnavailable && list.description?.text ? (
          <SizableText size="$bodySm" color="$textSubdued" textAlign="center">
            {list.description.text}
          </SizableText>
        ) : null}
      </YStack>
    );
  }

  // A whole-stake withdrawal lists the stakes where the amount box stands
  // (D397); a partial one keeps the box, under them
  const listsInPlace = !allowPartialWithdraw;
  return (
    <YStack gap="$4">
      {listsInPlace ? null : <YStack px="$5">{rows}</YStack>}
      <EarnWithdrawForm
        // Other terms are another form. A stake picked is the same form with
        // another stake to withdraw: the form takes its identity and amount,
        // and its list, its button and its rows stay where they are
        // (OK-69809)
        key={allowPartialWithdraw ? 'part' : 'whole'}
        isInModalContext={isInModalContext}
        accountAddress={protocolInfo.earnAccount?.accountAddress || ''}
        price={tokenInfo.price ? String(tokenInfo.price) : '0'}
        decimals={protocolInfo.protocolInputDecimals ?? token.decimals}
        balance={
          picked && new BigNumber(picked.amount).isFinite()
            ? new BigNumber(picked.amount).toFixed()
            : '0'
        }
        accountId={accountId}
        networkId={networkId}
        initialAmount={
          picked && !allowPartialWithdraw ? picked.amount : undefined
        }
        preserveSubmittedAmount={!allowPartialWithdraw}
        tokenSymbol={symbol}
        requestSymbol={symbol}
        tokenImageUri={token.logoURI}
        providerName={provider}
        providerLogo={protocolInfo.providerDetail.logoURI}
        protocolInfo={protocolInfo}
        tokenInfo={tokenInfo}
        identity={picked?.id}
        onConfirm={onConfirm}
        withdrawAssetsReady
        minAmount={
          Number(protocolInfo.minUnstakeAmount) > 0
            ? String(protocolInfo.minUnstakeAmount)
            : undefined
        }
        protocolVault={vault ?? ''}
        isDisabled={isDisabled || !picked}
        beforeFooter={beforeFooter}
        footerActionOverride={footerActionOverride}
        showApyDetail={showApyDetail}
        offerSwitch={offerSwitch}
        inputTitle={intl.formatMessage({ id: ETranslations.content__amount })}
        amountSlot={listsInPlace ? rows : undefined}
        actionLabel={actionLabel}
        approveTarget={
          withdrawApproveSpender && withdrawApproveToken
            ? {
                accountId,
                networkId,
                spenderAddress: withdrawApproveSpender,
                token: withdrawApproveToken,
              }
            : undefined
        }
        currentAllowance={withdrawAllowance?.allowanceParsed}
        receiptTokenRate={
          withdrawApprove?.receiptTokenRate ??
          protocolInfo.receiptTokenRate ??
          protocolInfo.morphoTokenRate
        }
      />
    </YStack>
  );
}
