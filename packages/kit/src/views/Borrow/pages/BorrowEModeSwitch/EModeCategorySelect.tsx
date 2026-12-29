import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Icon, SizableText, XStack, YStack } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useEarnPhonePhase } from '@onekeyhq/kit/src/views/Earn/earnPhoneRollout';
import { isEarnDesktopDesignPlatform } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalStakingRoutes } from '@onekeyhq/shared/src/routes';

import { buildCategoryRowActivationProps } from './categoryRowActivation';
import { type IEModeRow, buildEModeSelectDescription } from './emodeUtils';

/**
 * Whether "Needs action" stands beside a category's subtitle in the caution
 * color (D480, D481): the desktop design's way, and the phone design's once
 * its sheets ship (P280, P281). The old phone flow writes it into the
 * subtitle text instead
 */
export function useShowsEModeCautionBeside(): boolean {
  const isSheetsPhaseOn = useEarnPhonePhase('sheets');
  return isEarnDesktopDesignPlatform() || isSheetsPhaseOn;
}

export function EModeSubtitleLine({
  text,
  needsAction,
  showsCautionBeside,
  hideEmptyText = false,
}: {
  text: string;
  needsAction: boolean;
  showsCautionBeside: boolean;
  hideEmptyText?: boolean;
}) {
  const intl = useIntl();
  return showsCautionBeside ? (
    <XStack ai="center" gap="$2">
      {text || !hideEmptyText ? (
        <SizableText
          size="$bodySm"
          color="$textSubdued"
          numberOfLines={1}
          flexShrink={1}
        >
          {text}
        </SizableText>
      ) : null}
      {needsAction ? (
        <SizableText
          size="$bodySm"
          color="$textCaution"
          numberOfLines={1}
          flexShrink={1}
        >
          {intl.formatMessage({
            id: ETranslations.defi_emode_need_action,
          })}
        </SizableText>
      ) : null}
    </XStack>
  ) : (
    <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
      {text}
    </SizableText>
  );
}

export function EModeCategorySelect({
  rows,
  scope,
  currentEModeId,
  value,
  userSelection,
  disabled,
  onChange,
  onOpen,
}: {
  rows: IEModeRow[];
  // Identifies the live status shared with the picker.
  scope: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
  };
  currentEModeId: number;
  value: number | null;
  // Null lets the picker follow its current category as live status changes.
  userSelection: number | null;
  disabled?: boolean;
  onOpen: () => void;
  onChange: (eModeId: number, observedCurrentEModeId: number | null) => void;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const selectedRow = rows.find((row) => row.eModeId === value);
  const showsCautionBeside = useShowsEModeCautionBeside();
  const selectedDescription = useMemo(() => {
    if (!selectedRow) {
      return '';
    }
    return buildEModeSelectDescription({
      row: selectedRow,
      currentEModeId,
      currentText: intl.formatMessage({ id: ETranslations.global_current }),
      offText: intl.formatMessage({ id: ETranslations.defi_emode_off_desc }),
      formatMaxLtv: (ltv) =>
        intl.formatMessage({ id: ETranslations.defi_emode_max_ltv }, { ltv }),
      needsActionText: intl.formatMessage({
        id: ETranslations.defi_emode_need_action,
      }),
      includeNeedsAction: !showsCautionBeside,
    });
  }, [currentEModeId, intl, showsCautionBeside, selectedRow]);

  // Push within the existing modal so returning preserves the switch page.
  const openCategoryPicker = useCallback(() => {
    if (disabled) {
      return;
    }
    onOpen();
    navigation.push(EModalStakingRoutes.BorrowEModeCategorySelect, {
      ...scope,
      selectedEModeId: userSelection,
      onSelect: onChange,
    });
  }, [disabled, navigation, onChange, onOpen, scope, userSelection]);

  return (
    <XStack
      testID="borrow-e-mode-category-select"
      minHeight="$12"
      px="$3.5"
      py="$2.5"
      borderWidth={1}
      borderColor="$borderSubdued"
      borderRadius="$3"
      borderCurve="continuous"
      ai="center"
      opacity={disabled ? 0.5 : 1}
      {...buildCategoryRowActivationProps({
        disabled,
        onActivate: openCategoryPicker,
        outlineOffset: 1,
      })}
    >
      <YStack flex={1} minWidth={0}>
        <SizableText size="$bodyLgMedium" numberOfLines={1}>
          {selectedRow?.displayLabel}
        </SizableText>
        <EModeSubtitleLine
          text={selectedDescription}
          showsCautionBeside={showsCautionBeside}
          needsAction={Boolean(
            selectedRow &&
            selectedRow.eModeId !== currentEModeId &&
            !selectedRow.isOff &&
            selectedRow.canSwitch === false,
          )}
        />
      </YStack>
      <Icon
        flexShrink={0}
        name="ChevronRightSmallOutline"
        size="$5"
        color="$iconSubdued"
      />
    </XStack>
  );
}
