import { useCallback, useMemo } from 'react';
import type { ReactElement } from 'react';

import { useIntl } from 'react-intl';

import {
  Icon,
  SegmentControl,
  SizableText,
  Stack,
  Tooltip,
  XStack,
} from '@onekeyhq/components';
import type {
  ISegmentControlItemStyleProps,
  ISegmentControlLabelState,
  ISegmentControlOption,
  ISegmentControlSize,
  ISizableTextProps,
  IXStackProps,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';

import { useIsEarnDesktopDesign } from '../../hooks/useEarnLayout';

import { getEarnWayEta } from './earnWays.utils';

import type { IEarnWay, IEarnWaysState } from './earnWays.types';
import type { IEarnFeeShortfall } from './useEarnFeeShortfall';

// A mark is the way's icon alone: 40 px on the desktop track, 48 on touch.
// The desktop mark has no padding, so its hover label covers all of it.
const MARK_STYLE: Record<ISegmentControlSize, ISegmentControlItemStyleProps> = {
  medium: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: 'auto',
    w: 40,
    px: 0,
    py: 0,
    ai: 'center',
    jc: 'center',
  },
  large: { flexGrow: 0, flexShrink: 0, flexBasis: 'auto', w: 48, px: 0 },
};
// The floating SegmentControl has no hover background of its own.
const HOVER_STYLE = { bg: '$bgHover' } as const;
// While a bridge or swap runs the other ways sit at 40%, a little dimmer than
// a disabled segment.
const LOCKED_OPACITY = 0.4;

/** The fee row's value when the fee coin is short: red words, nothing to press. */
export function EarnFeeShortReason({ children, ...rest }: ISizableTextProps) {
  return (
    <SizableText
      size="$bodyMdMedium"
      color="$textCritical"
      numberOfLines={1}
      {...rest}
    >
      {children}
    </SizableText>
  );
}

/**
 * Why the fee cannot be paid, for the fee row and the compact row. A form
 * that spans two networks names the one that is short (withNetwork).
 */
export function useEarnFeeShortReason(
  feeShortfall: IEarnFeeShortfall | undefined,
  { withNetwork = false }: { withNetwork?: boolean } = {},
) {
  const intl = useIntl();
  if (!feeShortfall?.isShort) return undefined;
  const { symbol } = feeShortfall.token;
  // Interim until earn_fee_not_enough__msg ('Not enough {token}') and
  // earn_fee_not_enough_on_network__msg ('Not enough {token} on {network}')
  // land
  const coin =
    withNetwork && feeShortfall.networkName
      ? intl.formatMessage(
          { id: ETranslations.binance_deposit_asset_on_network__desc },
          { symbol, network: feeShortfall.networkName },
        )
      : symbol;
  return intl.formatMessage(
    { id: ETranslations.insufficient_native_for_network_fees__msg },
    { symbol: coin },
  );
}

/**
 * The fee row's value while a bridge or swap brings the fee coin in: the
 * balance it spends and the quote's wait, or that balance's network until
 * Swap history lists the order. Nothing to press.
 */
export function EarnWaysFundingValue({
  ways: state,
  testID = 'earn-ways-funding',
  ...rest
}: { ways: IEarnWaysState } & Omit<IXStackProps, 'children'>) {
  const intl = useIntl();
  const { funding, networkNames } = state;
  if (!funding) return null;
  const { source } = funding;
  const eta = getEarnWayEta(funding.estimatedSeconds);
  let text =
    networkNames[source.networkId] ||
    source.token.networkName ||
    source.token.symbol;
  if (eta) {
    // Interim until earn_ways_eta_about_sec__msg and
    // earn_ways_eta_about_min__msg ('About {number} min') land
    text = intl.formatMessage(
      {
        id:
          eta.unit === 'sec'
            ? ETranslations.receive_arrival_time_sec
            : ETranslations.receive_arrival_time_min,
      },
      { number: eta.value },
    );
  }
  return (
    <XStack ai="center" gap="$1.5" testID={testID} {...rest}>
      <Token
        size="xs"
        tokenImageUri={source.token.logoURI}
        networkId={source.networkId}
        showNetworkIcon
        symbol={source.token.symbol}
      />
      <SizableText size="$bodyMdMedium" numberOfLines={1}>
        {text}
      </SizableText>
    </XStack>
  );
}

function EarnWayIcon({
  way,
  size,
  active,
}: {
  way: IEarnWay;
  size: ISegmentControlSize;
  /** Picked or hovered */
  active: boolean;
}) {
  if (way.source) {
    return (
      <Token
        size={size === 'large' ? 'sm' : 'xs'}
        tokenImageUri={way.source.token.logoURI}
        networkId={way.source.networkId}
        showNetworkIcon
        symbol={way.source.token.symbol}
      />
    );
  }
  return (
    <Icon
      name={way.kind === 'card' ? 'CreditCardOutline' : 'DownloadOutline'}
      size={size === 'large' ? '$6' : '$5'}
      color={active ? '$icon' : '$iconSubdued'}
    />
  );
}

export type IEarnWaysRowProps = {
  ways: IEarnWaysState;
  /** No line to spare (the Loans window): marks only, after the reason */
  compact?: boolean;
  /** compact: the red words the line starts with */
  reason?: string;
} & Omit<IXStackProps, 'children'>;

/**
 * The form's second button where Buy and Receive both stand as buttons: it
 * runs Receive, the main button Buy
 */
export function getEarnWaysSecondaryAction(
  state: IEarnWaysState | undefined,
  options?: { disabled?: boolean },
): IEarnFormSecondaryAction | undefined {
  const secondary = state?.secondary;
  const runWay = state?.runWay;
  if (!secondary || !runWay) return undefined;
  return {
    label: secondary.label,
    disabled: options?.disabled,
    onPress: () => {
      void runWay(secondary.key);
    },
  };
}

export type IEarnFormSecondaryAction = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
};

/**
 * One SegmentControl over the form's button. The picked way spells out its
 * name (and, for a balance the wallet holds, what is there); the others are
 * marks that name themselves on hover on desktop. Two ways spell both. A
 * press moves the pick, and the button, from useEarnWays, runs it.
 */
export function EarnWaysRow({
  ways: state,
  compact,
  reason,
  testID = 'earn-ways-row',
  ...rest
}: IEarnWaysRowProps) {
  const intl = useIntl();
  const isDesktopDesign = useIsEarnDesktopDesign();
  const size: ISegmentControlSize = isDesktopDesign ? 'medium' : 'large';
  const { ways, picked, locked, networkNames, pick } = state;
  const pickedKey = picked?.key;
  let mode: 'compact' | 'all' | 'picked' = 'picked';
  if (compact) {
    mode = 'compact';
  } else if (ways.length <= 2) {
    mode = 'all';
  }

  const options = useMemo<ISegmentControlOption[]>(
    () =>
      ways.map((way) => {
        let name: string;
        // Interim until earn_ways_card_or_apple_pay__title lands. Receive is
        // named as the wallet names it (12-10)
        if (way.kind === 'card') {
          name = intl.formatMessage({ id: ETranslations.global_buy_crypto });
        } else if (way.kind === 'receive') {
          name = intl.formatMessage({ id: ETranslations.global_receive });
        } else {
          name =
            networkNames[way.source?.networkId ?? ''] ||
            way.source?.token.networkName ||
            way.source?.token.symbol ||
            '';
        }
        const balance = way.source
          ? `${numberFormat(way.source.amount, { formatter: 'balance' })} ${
              way.source.token.symbol
            }`
          : undefined;
        const fullName = balance ? `${name} ${balance}` : name;
        const isPicked = way.key === pickedKey;
        const isHeldBack = locked && !isPicked;
        const spelled = mode === 'all' || (mode === 'picked' && isPicked);
        const label = ({
          active,
          hovered,
        }: ISegmentControlLabelState): ReactElement => {
          const icon = (
            <EarnWayIcon way={way} size={size} active={active || hovered} />
          );
          if (!spelled) {
            // Only a desktop mark names itself on hover, and a locked row has
            // no hover at all.
            if (size !== 'medium' || isHeldBack) return icon;
            return (
              <Tooltip
                triggerAsChild
                renderTrigger={
                  <Stack alignSelf="stretch" flex={1} ai="center" jc="center">
                    {icon}
                  </Stack>
                }
                renderContent={fullName}
                placement="top"
              />
            );
          }
          return (
            <XStack
              ai="center"
              jc="center"
              gap="$2"
              minWidth={0}
              flexShrink={1}
            >
              {icon}
              <SizableText
                size="$bodyMdMedium"
                color={mode === 'all' && !active ? '$textSubdued' : '$text'}
                numberOfLines={1}
                flexShrink={0}
              >
                {name}
              </SizableText>
              {balance ? (
                <SizableText
                  size="$bodyMd"
                  color="$textSubdued"
                  numberOfLines={1}
                  flexShrink={1}
                >
                  {balance}
                </SizableText>
              ) : null}
            </XStack>
          );
        };
        // The pick is not pressable, so it has no hover either.
        const canHover = size === 'medium' && !isPicked && !isHeldBack;
        return {
          value: way.key,
          label,
          testID: `earn-way-${way.kind}`,
          accessibilityLabel: fullName,
          disabled: isHeldBack,
          itemStyleProps: {
            ...(spelled ? undefined : MARK_STYLE[size]),
            ...(canHover && { hoverStyle: HOVER_STYLE }),
            ...(isHeldBack && { opacity: LOCKED_OPACITY }),
          },
        };
      }),
    [intl, locked, mode, networkNames, pickedKey, size, ways],
  );
  const handleChange = useCallback(
    (value: string | number) => pick(String(value)),
    [pick],
  );

  if (!state.visible || !pickedKey) return null;
  // Buy and Receive stand as the form's buttons: nothing to pick between
  if (state.secondary || state.buttonsOnly) {
    return compact && reason ? (
      <XStack ai="center" minHeight={32} testID={testID} {...rest}>
        <EarnFeeShortReason flexShrink={1}>{reason}</EarnFeeShortReason>
      </XStack>
    ) : null;
  }
  const control = (
    <SegmentControl
      value={pickedKey}
      options={options}
      onChange={handleChange}
      fullWidth={!compact}
      size={size}
      exposePressedState
    />
  );
  if (compact) {
    return (
      <XStack
        ai="center"
        jc="space-between"
        gap="$2"
        minHeight={32}
        testID={testID}
        {...rest}
      >
        {reason ? (
          <EarnFeeShortReason flexShrink={1}>{reason}</EarnFeeShortReason>
        ) : (
          <Stack />
        )}
        {control}
      </XStack>
    );
  }
  return (
    <XStack testID={testID} {...rest}>
      {control}
    </XStack>
  );
}
