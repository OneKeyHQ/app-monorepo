import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, XStack, useInPageDialog } from '@onekeyhq/components';
import {
  usePerpsActiveAssetAtom,
  usePerpsActiveAssetDataAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { usePerpsAccountDisplayState } from '../../../hooks/usePerpsAccountDisplayState';
import { PerpTestIDs } from '../../../testIDs';
import { showMarginModeDialog } from '../modals/MarginModeModal';

interface IMarginModeSelectorProps {
  disabled?: boolean;
  isMobile?: boolean;
}

const MarginModeSelector = ({
  disabled = false,
  isMobile = false,
}: IMarginModeSelectorProps) => {
  const intl = useIntl();
  const [activeAssetData] = usePerpsActiveAssetDataAtom();
  const [selectedSymbol] = usePerpsActiveAssetAtom();
  const { snapshotEntry, isActiveAccountForSelection } =
    usePerpsAccountDisplayState();
  const liveMode = isActiveAccountForSelection
    ? activeAssetData?.leverage?.type
    : undefined;
  const cachedMode =
    snapshotEntry?.activeAsset?.coin === selectedSymbol?.coin
      ? snapshotEntry.activeAsset.leverage?.type
      : undefined;
  const isReadyForInteraction = Boolean(liveMode && activeAssetData);

  const currentModeLabel = useMemo(() => {
    const currentMode = liveMode || cachedMode || 'isolated';
    return currentMode === 'cross'
      ? intl.formatMessage({ id: ETranslations.perp_trade_cross })
      : intl.formatMessage({ id: ETranslations.perp_trade_isolated });
  }, [cachedMode, intl, liveMode]);

  const dialog = useInPageDialog();

  const handlePress = () => {
    if (disabled || !isReadyForInteraction) return;
    showMarginModeDialog(selectedSymbol?.coin, intl, dialog);
  };

  return (
    <XStack
      testID={PerpTestIDs.MarginModeSelector}
      onPress={handlePress}
      disabled={disabled || !isReadyForInteraction}
      width="100%"
      height={isMobile ? 32 : 30}
      bg={isMobile ? '$bgSubdued' : '$bgStrong'}
      borderRadius="$2"
      alignItems="center"
      justifyContent="center"
      px={isMobile ? '$2.5' : '$3'}
      cursor="default"
      hoverStyle={{
        bg: '$bgStrongHover',
      }}
      pressStyle={{
        bg: '$bgStrongActive',
      }}
    >
      <SizableText size="$bodyMdMedium" numberOfLines={1}>
        {currentModeLabel}
      </SizableText>
    </XStack>
  );
};

MarginModeSelector.displayName = 'MarginModeSelector';

export { MarginModeSelector };
