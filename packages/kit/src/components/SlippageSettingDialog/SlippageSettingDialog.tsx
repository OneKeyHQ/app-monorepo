import {
  Fragment,
  memo,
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
  const [swapSlippageStatus, setSwapSlippageStatus] = useState(swapSlippage);
  // Presses and native text events can arrive before React commits the mode.
  const requestedMode = useRef(swapSlippage.key);
  const compact = sheetLayout?.compact;
  // Short screens need the warning directly under the input, above Save.
  const stackPresets = sheetLayout && !compact;
  const intl = useIntl();

  const [edit, setEdit] = useState<{
    text: string;
    invalid?: boolean;
    message?: string;
  }>();
  const handleSlippageChange = useMemo(() => {
    const update = (text: string) => {
      if (
        sheetLayout &&
        requestedMode.current === ESwapSlippageSegmentKey.AUTO
      ) {
        return;
      }
      const value = new BigNumber(text);
      if (
        value.isNaN() ||
        value.isNegative() ||
        value.gt(swapSlippageMaxValue)
      ) {
        setEdit({
          text,
          invalid: true,
          message: intl.formatMessage({
            id: ETranslations.slippage_tolerance_error_message,
          }),
        });
        return;
      }
      setSwapSlippageStatus({
        key: ESwapSlippageSegmentKey.CUSTOM,
        value: value.toNumber(),
      });
      let message: string | undefined;
      if (value.lte(swapSlippageWillFailMinValue)) {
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
      setEdit({ text, message });
    };
    // The sheet must save the visible edit even if Save is tapped immediately.
    return sheetLayout ? update : debounce(update, 350);
  }, [intl, sheetLayout]);

  const isCustom = swapSlippageStatus.key === ESwapSlippageSegmentKey.CUSTOM;
  // Mount a fresh native editor for autoFocus, but keep it attached through
  // the return to Auto so Android still has its window token for dismissal.
  const [editorKey, setEditorKey] = useState(0);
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
      swapSlippage={swapSlippageStatus}
      onChangeText={handleSlippageChange}
      props={
        sheetLayout
          ? {
              autoScrollToTop: false,
              value:
                edit?.text ??
                formatSlippageInputDisplayValue(swapSlippageStatus.value),
            }
          : undefined
      }
      testID="swap-slippage-custom-input"
    />
  );
  const presets = useMemo(
    () => (
      <XStack>
        {swapSlippageCustomDefaultList.map((item: number, index: number) => (
          <Fragment key={item}>
            <Button
              testID="slippage-setting-dialog-key-value-btn"
              flex={stackPresets ? 1 : undefined}
              variant="secondary"
              size="medium"
              borderTopRightRadius={index !== 2 ? 0 : '$2'}
              borderBottomRightRadius={index !== 2 ? 0 : '$2'}
              borderTopLeftRadius={index !== 0 ? 0 : '$2'}
              borderBottomLeftRadius={index !== 0 ? 0 : '$2'}
              onPress={() => {
                if (
                  stackPresets &&
                  requestedMode.current === ESwapSlippageSegmentKey.AUTO
                )
                  return;
                // A preset can equal the previous number while the typed text differs.
                setEdit({ text: String(item) });
                setSwapSlippageStatus({
                  key: ESwapSlippageSegmentKey.CUSTOM,
                  value: item,
                });
              }}
            >{`${item}${
              index === swapSlippageCustomDefaultList.length - 1 ? '  ' : ''
            }%`}</Button>
            {index !== swapSlippageCustomDefaultList.length - 1 ? (
              <Divider vertical />
            ) : null}
          </Fragment>
        ))}
      </XStack>
    ),
    [stackPresets],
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
        value={swapSlippageStatus.key}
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
          const keyValue = value as ESwapSlippageSegmentKey;
          const auto = keyValue === ESwapSlippageSegmentKey.AUTO;
          if (sheetLayout) {
            if (requestedMode.current === keyValue) return;
            requestedMode.current = keyValue;
            // Auto must keep the attached editor, even after batched presses.
            setEditorKey(auto ? editorKey : editorKey + 1);
            if (auto) setEdit(undefined);
          }
          setSwapSlippageStatus({
            key: keyValue,
            value: auto ? autoValue : swapSlippage.value,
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
          onSave(swapSlippageStatus, close);
        }}
      />
    </YStack>
  );
};

export default memo(SlippageSettingDialog);
