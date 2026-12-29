import { forwardRef } from 'react';

import {
  AutoSizeInput,
  Icon,
  NumberSizeableText,
  Skeleton,
  Stack,
  XStack,
  useMedia,
} from '@onekeyhq/components';
import type {
  IAutoSizeInputProps,
  IAutoSizeInputRef,
  IInputProps,
  ISizableTextProps,
  IStackProps,
} from '@onekeyhq/components';
import type { NUMBER_FORMATTER } from '@onekeyhq/shared/src/utils/numberUtils';

// Size token \u2192 the Skeleton variant whose total height matches that token's
// lineHeight (the Skeleton statics are built on that contract).
const VALUE_SIZE_SKELETONS: Record<
  string,
  (props: { children?: React.ReactNode }) => React.ReactNode
> = {
  '$bodySm': Skeleton.BodySm,
  '$bodyMd': Skeleton.BodyMd,
  '$bodyMdMedium': Skeleton.BodyMd,
  '$bodyLg': Skeleton.BodyLg,
  '$bodyLgMedium': Skeleton.BodyLg,
  '$headingSm': Skeleton.HeadingSm,
  '$headingMd': Skeleton.HeadingMd,
  '$headingLg': Skeleton.HeadingLg,
  '$headingXl': Skeleton.HeadingXl,
  '$heading2xl': Skeleton.Heading2Xl,
};

export type IAutoSizeAmountInputRef = IAutoSizeInputRef;

type IAutoSizeAmountInputProps = {
  value?: string;
  inputTestID?: string;
  maxDecimals?: number;
  trimExcessZeros?: boolean;
  commitIdenticalPaste?: boolean;
  onChange?: IAutoSizeInputProps['onChangeText'];
  validator?: (value: string) => boolean;
  reversible?: boolean;
  tokenSymbol?: string;
  inlineTextAlignMode?: 'auto' | 'center';
  editor?: IAutoSizeInputProps['editor'];
  autoSize?: boolean;
  inputAnimation?: 'typing' | 'instant';
  // Cap the display font (in px). Defaults to the full 56*scale ramp; pass a
  // smaller value to line the amount up with a sibling hero.
  maxFontSize?: number;
  inputProps?: Omit<IInputProps, 'value' | 'onChangeText' | 'onChange'> & {
    loading?: boolean;
  };
  valueProps?: {
    value?: string;
    color?: string;
    // Typography of the converted-value line. Defaults to '$headingLg'.
    size?: ISizableTextProps['size'];
    onPress?: () => void;
    loading?: boolean;
    currency?: string;
    tokenSymbol?: string;
    formatter?: keyof typeof NUMBER_FORMATTER;
    moreComponent?: React.ReactNode;
  };
  extraContent?: React.ReactNode;
  // Paste and hardware keys for a read-only amount
  onExternalInput?: IAutoSizeInputProps['onExternalInput'];
} & Omit<IStackProps, 'onChange'>;

function AutoSizeAmountInputComponent(
  {
    inputProps,
    inputTestID,
    maxDecimals,
    trimExcessZeros,
    commitIdenticalPaste,
    reversible,
    onChange,
    validator,
    value: controlledValue,
    valueProps,
    tokenSymbol,
    inlineTextAlignMode,
    autoSize,
    inputAnimation,
    editor,
    maxFontSize: maxFontSizeProp,
    extraContent,
    onExternalInput,
    ...rest
  }: IAutoSizeAmountInputProps,
  ref: React.Ref<IAutoSizeAmountInputRef>,
) {
  const { md } = useMedia();
  const animation = autoSize === false ? 'instant' : inputAnimation;
  const valueSize = valueProps?.size ?? '$headingLg';
  // Typography-matched: each Skeleton variant's total height equals the same
  // token's lineHeight, so the loading toggle never shifts layout. Keep this
  // map covering every size the prop accepts in practice.
  const ValueSkeleton =
    VALUE_SIZE_SKELETONS[valueSize as string] ?? Skeleton.HeadingLg;

  return (
    <Stack alignItems="center" width="100%" {...rest}>
      {inputProps?.loading ? (
        <Stack py="$4">
          <Skeleton h="$12" w="$40" />
        </Stack>
      ) : (
        <AutoSizeInput
          ref={ref}
          testID={inputTestID}
          value={controlledValue ?? ''}
          onChangeText={onChange}
          validator={validator}
          maxDecimals={maxDecimals}
          trimExcessZeros={trimExcessZeros}
          commitIdenticalPaste={commitIdenticalPaste}
          maxFontSize={maxFontSizeProp}
          prefix={inputProps?.leftAddOnProps?.label as string | undefined}
          suffix={tokenSymbol}
          inlineTextAlignMode={inlineTextAlignMode}
          autoSize={autoSize}
          textAlign={autoSize === false ? 'center' : undefined}
          fontWeight={autoSize === false ? '500' : undefined}
          height={
            autoSize === false
              ? Math.ceil((maxFontSizeProp ?? 48) * 1.3)
              : undefined
          }
          fontSize={autoSize === false ? (maxFontSizeProp ?? 48) : undefined}
          animated={
            animation === undefined ? undefined : animation === 'typing'
          }
          editor={editor}
          onExternalInput={onExternalInput}
          placeholder={inputProps?.placeholder}
          editable={inputProps?.editable}
          keyboardType={inputProps?.keyboardType}
          returnKeyType={inputProps?.returnKeyType}
          onFocus={inputProps?.onFocus}
          onBlur={inputProps?.onBlur}
        />
      )}
      {valueProps || reversible ? (
        <XStack
          alignItems="center"
          mt={md ? '$0' : '$2'}
          py="$1.5"
          px="$1"
          borderRadius="$2"
          alignSelf="center"
          maxWidth="100%"
          minWidth={0}
          overflow="hidden"
          disabled={valueProps?.loading}
          onPress={valueProps?.onPress}
          {...(reversible && {
            userSelect: 'none',
            hoverStyle: {
              bg: '$bgHover',
            },
            pressStyle: {
              bg: '$bgActive',
            },
          })}
        >
          {valueProps?.loading ? (
            <ValueSkeleton />
          ) : (
            <>
              <NumberSizeableText
                formatter={valueProps?.formatter ?? 'value'}
                formatterOptions={{
                  currency: valueProps?.currency,
                  tokenSymbol: valueProps?.tokenSymbol,
                }}
                size={valueSize}
                color={valueProps?.color ?? '$textSubdued'}
                numberOfLines={1}
                flexShrink={1}
                minWidth={0}
                maxWidth="100%"
              >
                {valueProps?.value || '0.00'}
              </NumberSizeableText>
              {valueProps?.moreComponent}
              {reversible ? (
                <Icon
                  name="SwitchVerOutline"
                  size="$4"
                  color="$iconSubdued"
                  ml="$1.5"
                />
              ) : null}
            </>
          )}
        </XStack>
      ) : null}
      {extraContent}
    </Stack>
  );
}

export const AutoSizeAmountInput = forwardRef(AutoSizeAmountInputComponent);
