import {
  Fragment,
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { BigNumber } from 'bignumber.js';
import { debounce } from 'lodash';
import { useIntl } from 'react-intl';

import type { IDialogInstance } from '@onekeyhq/components';
import {
  Button,
  Dialog,
  Divider,
  Keyboard,
  SegmentControl,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  swapSlippageCustomDefaultList,
  swapSlippageItems,
  swapSlippageMaxValue,
  swapSlippageWillAheadMinValue,
  swapSlippageWillFailMinValue,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type { ISwapSlippageSegmentItem } from '@onekeyhq/shared/types/swap/types';
import { ESwapSlippageSegmentKey } from '@onekeyhq/shared/types/swap/types';

import {
  SlippageInput,
  formatSlippageInputDisplayValue,
} from './SlippageInput';

const SlippageSettingDialog = ({
  swapSlippage,
  onSave,
  autoValue,
  isMEV,
  sheetLayout,
}: {
  swapSlippage: ISwapSlippageSegmentItem;
  autoValue: number;
  onSave: (
    slippage: ISwapSlippageSegmentItem,
    close: IDialogInstance['close'],
  ) => void;
  isMEV: boolean;
  sheetLayout?: { compact: boolean };
}) => {
  const intl = useIntl();
  const compact = sheetLayout?.compact;
  // Short screens need the warning directly under the input, above Save.
  const stackPresets = sheetLayout && !compact;
  const [{ slippage, edit, editorKey }, setForm] = useState<{
    slippage: ISwapSlippageSegmentItem;
    edit?: { text: string; invalid: boolean; message?: string };
    editorKey: number;
  }>({ slippage: swapSlippage, editorKey: 0 });
  const isCustom = slippage.key === ESwapSlippageSegmentKey.CUSTOM;

  const applyValue = useCallback(
    (text: string) => {
      const value = new BigNumber(text);
      const invalid =
        value.isNaN() || value.isNegative() || value.gt(swapSlippageMaxValue);
      let message: string | undefined;
      if (invalid) {
        message = intl.formatMessage({
          id: ETranslations.slippage_tolerance_error_message,
        });
      } else if (value.lte(swapSlippageWillFailMinValue)) {
        message = intl.formatMessage(
          { id: ETranslations.slippage_tolerance_warning_message_2 },
          { number: swapSlippageWillFailMinValue },
        );
      } else if (value.gte(swapSlippageWillAheadMinValue)) {
        message = intl.formatMessage(
          { id: ETranslations.slippage_tolerance_warning_message_1 },
          { number: swapSlippageWillAheadMinValue },
        );
      }
      setForm((prev) => {
        // An edit can arrive after Auto was selected, even in the same batch.
        if (sheetLayout && prev.slippage.key === ESwapSlippageSegmentKey.AUTO) {
          return prev;
        }
        return {
          ...prev,
          slippage: invalid
            ? prev.slippage
            : { key: ESwapSlippageSegmentKey.CUSTOM, value: value.toNumber() },
          edit: { text, invalid, message },
        };
      });
    },
    [intl, sheetLayout],
  );
  // The sheet must save the visible edit even if Save is tapped immediately.
  const handleSlippageChange = useMemo(
    () => (sheetLayout ? applyValue : debounce(applyValue, 350)),
    [applyValue, sheetLayout],
  );

  const wasCustom = useRef(isCustom);
  useLayoutEffect(() => {
    if (sheetLayout && wasCustom.current && !isCustom) {
      Keyboard.dismiss();
    }
    wasCustom.current = isCustom;
  }, [isCustom, sheetLayout]);
  const input = (
    <SlippageInput
      key={editorKey}
      swapSlippage={slippage}
      onChangeText={handleSlippageChange}
      props={
        sheetLayout
          ? {
              autoScrollToTop: false,
              value:
                edit?.text ?? formatSlippageInputDisplayValue(slippage.value),
            }
          : undefined
      }
      testID="swap-slippage-custom-input"
    />
  );
  const presets = useMemo(
    () => (
      <XStack>
        {swapSlippageCustomDefaultList.map((item, index, items) => {
          const last = index === items.length - 1;
          return (
            <Fragment key={item}>
              <Button
                testID="slippage-setting-dialog-key-value-btn"
                flex={stackPresets ? 1 : undefined}
                variant="secondary"
                size="medium"
                borderTopRightRadius={last ? '$2' : 0}
                borderBottomRightRadius={last ? '$2' : 0}
                borderTopLeftRadius={index === 0 ? '$2' : 0}
                borderBottomLeftRadius={index === 0 ? '$2' : 0}
                onPress={() => applyValue(String(item))}
              >{`${item}${last ? '  ' : ''}%`}</Button>
              {last ? null : <Divider vertical />}
            </Fragment>
          );
        })}
      </XStack>
    ),
    [applyValue, stackPresets],
  );
  const warning =
    isCustom && edit?.message ? (
      <SizableText
        size="$bodySmMedium"
        color={edit.invalid ? '$textCritical' : '$textCaution'}
      >
        {edit.message}
      </SizableText>
    ) : null;

  const description = (
    <SizableText
      size={compact ? '$bodySm' : '$bodyMd'}
      color="$textSubdued"
      minHeight={stackPresets ? '$10' : undefined}
    >
      {intl.formatMessage({ id: ETranslations.slippage_tolerance_description })}
    </SizableText>
  );
  const details = isCustom ? warning : description;

  return (
    <YStack gap={compact ? '$2' : '$4'}>
      <SegmentControl
        fullWidth
        value={slippage.key}
        options={swapSlippageItems.map((item) => ({
          label: intl.formatMessage({
            id:
              item.key === ESwapSlippageSegmentKey.AUTO
                ? ETranslations.slippage_tolerance_switch_auto
                : ETranslations.slippage_tolerance_switch_custom,
          }),
          value: item.key,
        }))}
        onChange={(value) => {
          const key = value as ESwapSlippageSegmentKey;
          const auto = key === ESwapSlippageSegmentKey.AUTO;
          setForm((prev) => {
            if (sheetLayout && prev.slippage.key === key) return prev;
            return {
              slippage: { key, value: auto ? autoValue : swapSlippage.value },
              edit: sheetLayout ? undefined : prev.edit,
              // Use the mounted key even if several presses batch together.
              // Keep it to dismiss on Auto, remount for native autoFocus on Custom.
              editorKey: sheetLayout && !auto ? editorKey + 1 : editorKey,
            };
          });
        }}
      />
      {sheetLayout || isCustom ? (
        <XStack gap="$2.5">
          {input}
          {isCustom && !stackPresets ? presets : null}
        </XStack>
      ) : (
        input
      )}
      {sheetLayout ? (
        // Overlap both full-width cells so Yoga reserves the taller height,
        // including when the sheet opens directly in Custom.
        <XStack>
          <YStack
            w="100%"
            flexShrink={0}
            opacity={isCustom ? 0 : 1}
            pointerEvents="none"
            aria-hidden={isCustom}
          >
            {description}
          </YStack>
          {stackPresets || warning ? (
            <YStack
              w="100%"
              flexShrink={0}
              ml="-100%"
              gap="$1"
              opacity={isCustom ? 1 : 0}
              collapsable={false}
              pointerEvents={isCustom ? 'auto' : 'none'}
              aria-hidden={!isCustom}
            >
              {stackPresets ? presets : null}
              {warning}
            </YStack>
          ) : null}
        </XStack>
      ) : (
        details
      )}
      {isMEV ? (
        <>
          <Divider mt={compact ? '$0' : '$2'} />
          <YStack gap="$1">
            <SizableText size="$bodyLgMedium" color="$text">
              {intl.formatMessage({
                id: ETranslations.mev_protection_label,
              })}
            </SizableText>
            <SizableText
              size={compact ? '$bodySm' : '$bodyMd'}
              color="$textSubdued"
            >
              {intl.formatMessage({
                id: ETranslations.mev_protection_desc,
              })}
            </SizableText>
          </YStack>
        </>
      ) : null}

      <Dialog.Footer
        footerProps={compact ? { pb: '$3' } : undefined}
        showCancelButton={false}
        onConfirmText={intl.formatMessage({
          id: ETranslations.slippage_tolerance_button_save,
        })}
        confirmButtonProps={{
          variant: 'primary',
          disabled: isCustom && !!edit?.invalid,
        }}
        onConfirm={({ close }) => {
          onSave(slippage, close);
        }}
      />
    </YStack>
  );
};

export default memo(SlippageSettingDialog);
