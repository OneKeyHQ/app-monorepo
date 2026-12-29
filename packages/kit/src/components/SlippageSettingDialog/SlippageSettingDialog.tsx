import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react';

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
import {
  ESwapSlippageCustomStatus,
  ESwapSlippageSegmentKey,
} from '@onekeyhq/shared/types/swap/types';

import { SlippageInput } from './SlippageInput';

import type { TextInputInstance } from 'react-native';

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
  const compact = sheetLayout?.compact;
  // Short screens need the warning directly under the input, above Save.
  const stackPresets = sheetLayout && !compact;
  // A fitted Android sheet can resize a frame after its content.
  // Reuse the localized Auto description's space while the keyboard opens.
  const [descriptionHeight, setDescriptionHeight] = useState(0);
  const intl = useIntl();

  const [customValueState, setCustomValueState] = useState<{
    status: ESwapSlippageCustomStatus;
    message: string;
  }>({ status: ESwapSlippageCustomStatus.NORMAL, message: '' });
  const handleSlippageChange = useMemo(
    () =>
      debounce((value: string) => {
        const valueBN = new BigNumber(value);
        if (
          valueBN.isNaN() ||
          valueBN.isNegative() ||
          valueBN.gt(swapSlippageMaxValue)
        ) {
          setCustomValueState({
            status: ESwapSlippageCustomStatus.ERROR,
            message: intl.formatMessage({
              id: ETranslations.slippage_tolerance_error_message,
            }),
          });
          return;
        }
        setSwapSlippageStatus({
          key: ESwapSlippageSegmentKey.CUSTOM,
          value: valueBN.toNumber(),
        });
        if (valueBN.lte(swapSlippageWillFailMinValue)) {
          setCustomValueState({
            status: ESwapSlippageCustomStatus.WRONG,
            message: intl.formatMessage(
              {
                id: ETranslations.slippage_tolerance_warning_message_2,
              },
              { number: swapSlippageWillFailMinValue },
            ),
          });
          return;
        }
        if (valueBN.gte(swapSlippageWillAheadMinValue)) {
          setCustomValueState({
            status: ESwapSlippageCustomStatus.WRONG,
            message: intl.formatMessage(
              {
                id: ETranslations.slippage_tolerance_warning_message_1,
              },
              { number: swapSlippageWillAheadMinValue },
            ),
          });
          return;
        }
        setCustomValueState({
          status: ESwapSlippageCustomStatus.NORMAL,
          message: '',
        });
      }, 350),
    [intl],
  );

  const isCustom = swapSlippageStatus.key === ESwapSlippageSegmentKey.CUSTOM;
  const inputRef = useRef<TextInputInstance>(null);
  const focusAfterMount = !!sheetLayout && isCustom;
  useEffect(() => {
    if (!focusAfterMount) return;
    // Mount the new editor before requesting the IME. Focusing during
    // Android view attachment can restart its show animation mid-frame.
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [focusAfterMount]);
  const input = (
    <SlippageInput
      swapSlippage={swapSlippageStatus}
      onChangeText={handleSlippageChange}
      testID="swap-slippage-custom-input"
      props={focusAfterMount ? { autoFocus: false, ref: inputRef } : undefined}
    />
  );
  const presets = isCustom ? (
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
              if (sheetLayout) {
                handleSlippageChange.cancel();
              }
              setCustomValueState({
                status: ESwapSlippageCustomStatus.NORMAL,
                message: '',
              });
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
  ) : null;
  const warning =
    isCustom && customValueState.status !== ESwapSlippageCustomStatus.NORMAL ? (
      <SizableText
        size="$bodySmMedium"
        color={
          customValueState.status === ESwapSlippageCustomStatus.ERROR
            ? '$textCritical'
            : '$textCaution'
        }
      >
        {customValueState.message}
      </SizableText>
    ) : null;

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
          if (sheetLayout && keyValue === ESwapSlippageSegmentKey.AUTO) {
            // Release the live input before unmounting it. A pending edit
            // would otherwise switch the sheet back to Custom and refocus.
            handleSlippageChange.cancel();
            Keyboard.dismiss();
          }
          setSwapSlippageStatus({
            key: keyValue,
            value:
              keyValue === ESwapSlippageSegmentKey.AUTO
                ? autoValue
                : swapSlippage.value,
          });
        }}
      />
      {isCustom ? (
        <XStack gap="$2.5">
          {input}
          {stackPresets ? null : presets}
        </XStack>
      ) : (
        input
      )}
      {isCustom && sheetLayout ? (
        <YStack minHeight={descriptionHeight} gap="$1">
          {warning}
          {stackPresets ? presets : null}
        </YStack>
      ) : (
        warning
      )}
      {!isCustom ? (
        <SizableText
          size={compact ? '$bodySm' : '$bodyMd'}
          color="$textSubdued"
          minHeight={stackPresets ? '$10' : undefined}
          onLayout={
            sheetLayout
              ? (event) => setDescriptionHeight(event.nativeEvent.layout.height)
              : undefined
          }
        >
          {intl.formatMessage({
            id: ETranslations.slippage_tolerance_description,
          })}
        </SizableText>
      ) : null}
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
          disabled:
            swapSlippageStatus.key === ESwapSlippageSegmentKey.CUSTOM &&
            customValueState.status === ESwapSlippageCustomStatus.ERROR,
        }}
        onConfirm={({ close }) => {
          onSave(swapSlippageStatus, close);
        }}
      />
    </YStack>
  );
};

export default memo(SlippageSettingDialog);
