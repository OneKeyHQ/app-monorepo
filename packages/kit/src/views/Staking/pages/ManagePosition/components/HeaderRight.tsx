import { useEffect, useMemo, useRef } from 'react';

import { noop } from 'lodash';
import { useIntl } from 'react-intl';

import { Button, IconButton, XStack } from '@onekeyhq/components';
import { Tooltip } from '@onekeyhq/components/src/actions/Tooltip';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import { useIsEarnDesktopDesign } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import { useStakingPendingTxs } from '@onekeyhq/kit/src/views/Earn/hooks/useStakingPendingTxs';
import { RefreshCooldownButton } from '@onekeyhq/kit/src/views/Staking/components/RefreshCooldownButton';
import { PendingIndicator } from '@onekeyhq/kit/src/views/Staking/components/StakingActivityIndicator';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IEarnHistoryActionIcon,
  IStakeTag,
} from '@onekeyhq/shared/types/staking';

// What the controls show. A modal showing one side has no tab line to hold
// them, so it draws them in its own header from these
export type IHeaderRightViewProps = {
  pendingCount: number;
  historyText?: string;
  showHistory: boolean;
  // The form is still loading: the clock holds its place, not pressable yet
  // (D207)
  historyInactive?: boolean;
  showPendleControls: boolean;
  hasRefreshQuote: boolean;
  showQuoteRefresh?: boolean;
  refreshLoading?: boolean;
  refreshCooldownTrigger?: number;
  onHistory: () => void;
  onOpenSlippage: () => void;
  onRefreshQuote: () => void;
  // History by its icon alone, its word on hover, as the Swap page's
  // header keeps its controls (the Earn window)
  historyIconOnly?: boolean;
  isDesktopOfferPicker?: boolean;
  eagerHistoryTooltip?: boolean;
};

const HEADER_CONTROLS_ENTER = { opacity: 0 } as const;

// What a loading form lifts: the clock in its place, nothing else yet
export const LOADING_HEADER_CONTROLS: IHeaderRightViewProps = {
  pendingCount: 0,
  showHistory: true,
  historyInactive: true,
  showPendleControls: false,
  hasRefreshQuote: false,
  onHistory: noop,
  onOpenSlippage: noop,
  onRefreshQuote: noop,
};

export function HeaderRightView({
  pendingCount,
  historyText,
  showHistory,
  historyInactive,
  showPendleControls,
  hasRefreshQuote,
  showQuoteRefresh,
  refreshLoading,
  refreshCooldownTrigger,
  onHistory,
  onOpenSlippage,
  onRefreshQuote,
  historyIconOnly,
  isDesktopOfferPicker,
  eagerHistoryTooltip = false,
}: IHeaderRightViewProps) {
  const intl = useIntl();
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const showsRefresh = Boolean(showQuoteRefresh && hasRefreshQuote);
  const historyLabel =
    historyText || intl.formatMessage({ id: ETranslations.global_history });
  const historyIcon = (
    <IconButton
      testID="staking-has-content-btn"
      icon="ClockTimeHistoryOutline"
      variant="tertiary"
      size="small"
      title={eagerHistoryTooltip ? undefined : historyLabel}
      aria-label={historyLabel}
      hotKey
      // Waiting on the form, the clock holds its place and its look, and
      // answers no press: dimmed and back, it blinked at every switch of
      // protocol (QA 053)
      aria-disabled={historyInactive ? true : undefined}
      onPress={historyInactive ? undefined : onHistory}
    />
  );
  const historyIconView = eagerHistoryTooltip ? (
    <Tooltip
      renderTrigger={historyIcon}
      renderContent={historyLabel}
      placement="top"
      offset={12}
    />
  ) : (
    historyIcon
  );
  // The Earn window's clock stays put: History lists the pending
  // transactions too (T9)
  const showsClock =
    Boolean(historyIconOnly) && (showHistory || pendingCount > 0);
  // The picker remounts its header when the protocol changes. Its clock
  // is already visible in the loading header, so don't fade it in again.
  return (
    <XStack
      ai="center"
      gap="$3.5"
      transition="quick"
      animateOnly={ANIMATE_ONLY_OPACITY}
      enterStyle={
        isDesktopOfferPicker && showsClock ? undefined : HEADER_CONTROLS_ENTER
      }
    >
      {showPendleControls ? (
        <IconButton
          testID="staking-has-content-icon-btn"
          icon="SliderHorOutline"
          variant="tertiary"
          size="small"
          onPress={onOpenSlippage}
        />
      ) : null}
      {pendingCount > 0 && !historyIconOnly ? (
        <PendingIndicator num={pendingCount} onPress={onHistory} />
      ) : null}
      {showsClock ? historyIconView : null}
      {!pendingCount && showHistory && !historyInactive && !historyIconOnly ? (
        <Button
          testID="staking-has-content-btn"
          h="$8"
          // Last on the desktop line, its word ends at the content's edge: the
          // tertiary button's own margin takes its padding back
          {...(isEarnDesktopDesign && !showsRefresh
            ? undefined
            : { mr: 'unset' })}
          variant="tertiary"
          icon="ClockTimeHistoryOutline"
          size="small"
          onPress={onHistory}
        >
          {historyText}
        </Button>
      ) : null}
      {showsRefresh ? (
        <RefreshCooldownButton
          onPress={onRefreshQuote}
          loading={refreshLoading}
          triggerCooldown={refreshCooldownTrigger}
        />
      ) : null}
    </XStack>
  );
}

type IHeaderRightProps = {
  accountId?: string;
  networkId: string;
  stakeTag?: IStakeTag;
  historyAction?: IEarnHistoryActionIcon;
  onHistory?: (params?: { filterType?: string }) => void;
  onRefresh?: () => void;
  onRefreshPending?: (refreshFn: () => Promise<void>) => void;
  showSlippageControl?: boolean;
  showQuoteRefresh?: boolean;
  onRefreshQuote?: () => void;
  refreshLoading?: boolean;
  refreshCooldownTrigger?: number;
  onOpenSlippage?: () => void;
  // Hands the controls to the caller to draw (null: none to show) instead of
  // drawing them here
  onLift?: (view: IHeaderRightViewProps | null) => void;
  // History whenever it can open, though the server names none: an empty
  // one opens its empty state (a loan's one-side window, PORT-16)
  alwaysShowHistory?: boolean;
};

export const HeaderRight = ({
  accountId,
  networkId,
  stakeTag,
  historyAction,
  onHistory,
  onRefresh,
  onRefreshPending,
  showSlippageControl,
  showQuoteRefresh,
  onRefreshQuote,
  refreshLoading,
  refreshCooldownTrigger,
  onOpenSlippage,
  onLift,
  alwaysShowHistory,
}: IHeaderRightProps) => {
  const { pendingCount, refreshPending } = useStakingPendingTxs({
    accountId,
    networkId,
    stakeTag,
    onRefresh,
  });
  useEffect(() => {
    onRefreshPending?.(refreshPending);
  }, [onRefreshPending, refreshPending]);

  const showHistory = alwaysShowHistory
    ? Boolean(onHistory)
    : Boolean(historyAction && !historyAction.disabled);
  const showPendleControls = Boolean(showSlippageControl);
  const hasContent = Boolean(
    pendingCount || showHistory || showPendleControls || showQuoteRefresh,
  );
  const historyText = historyAction?.text.text;
  const hasRefreshQuote = Boolean(onRefreshQuote);

  // Handlers that stay the same while calling the latest ones, so handing the
  // controls out doesn't hand them out again on every render
  const handlersRef = useRef({ onHistory, onOpenSlippage, onRefreshQuote });
  useEffect(() => {
    handlersRef.current = { onHistory, onOpenSlippage, onRefreshQuote };
  }, [onHistory, onOpenSlippage, onRefreshQuote]);
  const handlers = useMemo(
    () => ({
      onHistory: () => handlersRef.current.onHistory?.(),
      onOpenSlippage: () => handlersRef.current.onOpenSlippage?.(),
      onRefreshQuote: () => handlersRef.current.onRefreshQuote?.(),
    }),
    [],
  );
  useEffect(() => {
    onLift?.(
      hasContent
        ? {
            pendingCount,
            historyText,
            showHistory,
            showPendleControls,
            hasRefreshQuote,
            showQuoteRefresh,
            refreshLoading,
            refreshCooldownTrigger,
            ...handlers,
          }
        : null,
    );
  }, [
    handlers,
    hasContent,
    hasRefreshQuote,
    historyText,
    onLift,
    pendingCount,
    refreshCooldownTrigger,
    refreshLoading,
    showHistory,
    showPendleControls,
    showQuoteRefresh,
  ]);
  useEffect(() => () => onLift?.(null), [onLift]);

  if (!hasContent || onLift) {
    return null;
  }

  return (
    <HeaderRightView
      pendingCount={pendingCount}
      historyText={historyText}
      showHistory={showHistory}
      showPendleControls={showPendleControls}
      hasRefreshQuote={hasRefreshQuote}
      showQuoteRefresh={showQuoteRefresh}
      refreshLoading={refreshLoading}
      refreshCooldownTrigger={refreshCooldownTrigger}
      {...handlers}
    />
  );
};
