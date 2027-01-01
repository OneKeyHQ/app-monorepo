import { useIntl } from 'react-intl';

import {
  Button,
  Empty,
  NATIVE_HIT_SLOP,
  SizableText,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IButtonProps } from '@onekeyhq/components';
import {
  HistoryExplorerButton,
  hasHistoryExplorer,
} from '@onekeyhq/kit/src/components/Empty/EmptyHistory';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { useHistoryFilterConditions } from './HistoryFilterContext';
import { HISTORY_FILTER_FOCUS_RING } from './HistoryFilterControls';
import { useHistoryFilterBarVisible } from './useHistoryFilterBarVisible';
import { focusHistoryFilterChip } from './useHistoryFilterLine';
import { formatHistoryFilterDate } from './useHistoryPeriods';

// `compact`: under rows already shown, while the rest of the answer loads.
export function HistoryFilterLoading({ compact }: { compact?: boolean }) {
  return (
    <YStack alignItems="center" py={compact ? '$5' : '$16'}>
      <Spinner size="small" />
    </YStack>
  );
}

const EXPLORER_BUTTON_PROPS: IButtonProps = {
  focusVisibleStyle: HISTORY_FILTER_FOCUS_RING,
  testID: 'history-filter-empty-explorer',
};

// No row matched. Laid out like the app's other "no results" screens, minus
// the illustration. The line under the title says how far the search could
// look: back to the oldest loaded day while older pages are left to load;
// once none are (and always on All Networks), recent activity only, in the
// words and with the block explorer the end of the list has (OK-69641). The
// way to look further sits beside the way back to everything.
export function HistoryFilterEmpty({
  scopeStart,
  recentOnly,
  onLoadMore,
  isLoadingMore,
}: {
  scopeStart?: number;
  recentOnly?: boolean;
  onLoadMore?: () => void;
  isLoadingMore?: boolean;
}) {
  const intl = useIntl();
  const filter = useHistoryFilterConditions();
  const barVisible = useHistoryFilterBarVisible();
  const {
    activeAccount: { wallet, account, indexedAccount, network, vaultSettings },
  } = useActiveAccount({ num: 0 });
  // A network without a block explorer ends its list without this line too.
  // So does a custom network whose explorer address was left blank: there is
  // nowhere to send the user, and the button would open nothing.
  const showExplorer =
    !!recentOnly &&
    hasHistoryExplorer(network, vaultSettings) &&
    !(network?.isCustomNetwork && !network.explorerURL);
  let description: string | undefined;
  if (showExplorer) {
    description = intl.formatMessage({
      id: ETranslations.wallet_history_footer_view_full_history_in_explorer,
    });
  } else if (scopeStart) {
    description = intl.formatMessage(
      { id: ETranslations.history_filter_empty_since__msg },
      { date: formatHistoryFilterDate(scopeStart) },
    );
  }
  return (
    <Empty
      testID="history-filter-empty"
      py="$16"
      title={intl.formatMessage({ id: ETranslations.global_no_results })}
      button={
        // Empty's own button sits $6 under the text; the title alone leaves $2.
        <YStack alignItems="center" gap="$6" mt={description ? 0 : '$4'}>
          {description ? (
            // Wider than Empty's own description column, so the Chinese
            // sentence breaks at its comma instead of inside a word.
            <SizableText
              size="$bodyLg"
              color="$textSubdued"
              textAlign="center"
              maxWidth={360}
              style={{
                wordBreak: 'keep-all',
                overflowWrap: 'anywhere',
                textWrap: 'balance',
              }}
            >
              {description}
            </SizableText>
          ) : null}
          <XStack gap="$2.5">
            {onLoadMore ? (
              <Button
                size="medium"
                variant="secondary"
                loading={isLoadingMore}
                focusVisibleStyle={HISTORY_FILTER_FOCUS_RING}
                testID="history-filter-empty-load-more"
                onPress={onLoadMore}
              >
                {intl.formatMessage({
                  id: ETranslations.history_load_more__action,
                })}
              </Button>
            ) : null}
            {showExplorer ? (
              <HistoryExplorerButton
                walletId={wallet?.id}
                accountId={account?.id}
                networkId={network?.id}
                indexedAccountId={indexedAccount?.id}
                account={account}
                network={network}
                vaultSettings={vaultSettings}
                buttonProps={EXPLORER_BUTTON_PROPS}
              />
            ) : null}
            {/* Small screens clear from the applied row right above. */}
            {filter && barVisible ? (
              <Button
                size="medium"
                variant="primary"
                focusVisibleStyle={HISTORY_FILTER_FOCUS_RING}
                testID="history-filter-empty-clear"
                onPress={() => {
                  // This screen goes away with the filters; focus goes back to
                  // the row instead of falling to the page.
                  focusHistoryFilterChip();
                  filter.clearConditions();
                }}
              >
                {intl.formatMessage({
                  id: ETranslations.history_filter_clear__action,
                })}
              </Button>
            ) : null}
          </XStack>
        </YStack>
      }
    />
  );
}

// A filtered list on a single network whose older pages are not loaded yet.
export function HistoryFilterLoadMore({
  onPress,
  isLoading,
  label,
  variant = 'secondary',
}: {
  onPress: () => void;
  isLoading?: boolean;
  label?: string;
  variant?: 'secondary' | 'tertiary';
}) {
  const intl = useIntl();
  return (
    <YStack alignItems="center" py={variant === 'tertiary' ? '$0' : '$5'}>
      <Button
        size="small"
        variant={variant}
        loading={isLoading}
        focusVisibleStyle={HISTORY_FILTER_FOCUS_RING}
        // A small button is about 28pt tall; this makes it 44 to a finger.
        hitSlop={NATIVE_HIT_SLOP}
        testID="history-filter-load-more"
        onPress={onPress}
      >
        {label ??
          intl.formatMessage({ id: ETranslations.history_load_more__action })}
      </Button>
    </YStack>
  );
}
