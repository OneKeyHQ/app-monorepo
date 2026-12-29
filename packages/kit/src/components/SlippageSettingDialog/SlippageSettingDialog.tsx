import { Fragment, memo, useMemo, useState } from 'react';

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

import { SlippageInput } from './SlippageInput';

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
  const intl = useIntl();

  const [edit, setEdit] = useState<{
    text: string;
    invalid?: boolean;
    message?: string;
  }>();
  const handleSlippageChange = useMemo(() => {
    const update = (text: string) => {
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
  const input = (
    <SlippageInput
      swapSlippage={swapSlippageStatus}
      onChangeText={handleSlippageChange}
      props={sheetLayout && edit ? { value: edit.text } : undefined}
      testID="swap-slippage-custom-input"
    />
  );
  const presets = (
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
          if (sheetLayout && keyValue === swapSlippageStatus.key) {
            return;
          }
          if (sheetLayout && keyValue === ESwapSlippageSegmentKey.AUTO) {
            setEdit(undefined);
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
          {isCustom && (stackPresets || warning) ? (
            <YStack w="100%" flexShrink={0} ml="-100%" gap="$1">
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
