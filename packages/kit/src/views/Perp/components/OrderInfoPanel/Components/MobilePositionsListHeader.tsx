import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import { Button, Checkbox, SizableText, XStack } from '@onekeyhq/components';
import { MOBILE_TRADING_FILTER_CHECKBOX_PROPS } from '@onekeyhq/kit/src/components/mobileTradingFilter';
import { usePositionFilterByCurrentTokenAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { showCloseAllPositionsDialog } from '../CloseAllPositionsModal';

interface IMobilePositionsListHeaderProps {
  totalPositionCount: number;
  canCloseAll: boolean;
  scopedAccountAddress?: string | null;
}

export function MobilePositionsListHeader({
  totalPositionCount,
  canCloseAll,
  scopedAccountAddress,
}: IMobilePositionsListHeaderProps) {
  const intl = useIntl();
  const [filterByCurrentToken, setFilterByCurrentToken] =
    usePositionFilterByCurrentTokenAtom();

  const handleCloseAll = useCallback(() => {
    if (canCloseAll) {
      void showCloseAllPositionsDialog(undefined, scopedAccountAddress);
    }
  }, [canCloseAll, scopedAccountAddress]);

  const handleFilterChange = useCallback(
    (value: boolean | 'indeterminate') => {
      setFilterByCurrentToken(value === true);
    },
    [setFilterByCurrentToken],
  );

  // Early return when no positions exist
  if (totalPositionCount === 0) {
    return null;
  }

  return (
    <XStack
      px="$5"
      pt="$2.5"
      justifyContent="space-between"
      alignItems="center"
      bg="$bgApp"
    >
      <Checkbox
        testID="perp-handle-filter-change-checkbox"
        label={intl.formatMessage({
          id: ETranslations.perps_hide_other_pairs,
        })}
        {...MOBILE_TRADING_FILTER_CHECKBOX_PROPS}
        value={filterByCurrentToken}
        onChange={handleFilterChange}
      />

      {/* Right: Close all button */}
      <Button
        testID="perp-btn"
        size="medium"
        py="$1"
        variant="secondary"
        disabled={totalPositionCount === 0 || !canCloseAll}
        onPress={handleCloseAll}
        childrenAsText={false}
      >
        <SizableText size="$bodySmMedium" position="relative" top={1}>
          {intl.formatMessage({ id: ETranslations.perp_position_close })}
        </SizableText>
      </Button>
    </XStack>
  );
}
