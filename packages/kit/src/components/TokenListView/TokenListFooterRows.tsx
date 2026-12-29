import { useCallback, useMemo } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Icon,
  Image,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IAccountToken } from '@onekeyhq/shared/types/token';

import { Currency } from '../Currency';

import {
  TOKEN_ROW_ICON_SIZE_COMPACT,
  TOKEN_ROW_TEXT_INSET,
} from './tokenListRowLayoutShared';

import type { AccessibilityActionEvent } from 'react-native';

// Home token list footer: the low-value, risky and add-token rows follow the
// token rows directly and are laid out like them (12px padding, the icon where
// token icons sit, the label on the symbol column).

const ROW_PADDING = 12;
const ACTIVATE_ACTIONS = [{ name: 'activate' as const }];

export type ITokenListFooterRowsLayout = 'table' | 'list';

// Every layout draws the 40px icon of the token rows above, in 56px rows.
const ROW_HEIGHT = 56;
const ICON_SIZE = TOKEN_ROW_ICON_SIZE_COMPACT;
// Low-value logos: four coins in a 2x2 group centered in the icon, so the
// group weighs like the round icons around it. A small gap keeps them apart;
// there is no ring around each face.
const COIN_SIZE = 17;
const COIN_GAP = 2;

function FooterRow({
  testID,
  isTable,
  icon,
  label,
  trailing,
  lineAbove,
  onPress,
}: {
  testID: string;
  // Table rows continue the token rows' lines and keep their last two thirds
  // (index.css): the total in the holdings column, starting on its left edge
  // as the holdings do, and an empty Swap column.
  isTable: boolean;
  icon: ReactNode;
  label: string;
  trailing?: ReactNode;
  lineAbove?: boolean;
  onPress: () => void;
}) {
  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onPress();
      }
    },
    [onPress],
  );
  // VoiceOver and TalkBack focus the label on its own (the row is no
  // accessibility element there), so activating it opens the row.
  const nativeActivate = useMemo(
    () =>
      platformEnv.isNative
        ? {
            accessibilityActions: ACTIVATE_ACTIONS,
            onAccessibilityAction: (event: AccessibilityActionEvent) => {
              if (event.nativeEvent.actionName === 'activate') {
                onPress();
              }
            },
          }
        : undefined,
    [onPress],
  );
  return (
    // A press anywhere on the row opens it. For keyboards and screen readers
    // the button is the label.
    <XStack
      testID={testID}
      h={ROW_HEIGHT}
      px={ROW_PADDING}
      gap="$3"
      alignItems="center"
      borderRadius="$3"
      userSelect="none"
      cursor="default"
      hoverStyle={{ bg: '$bgHover' }}
      pressStyle={{ bg: '$bgActive' }}
      onPress={onPress}
    >
      {isTable && lineAbove ? (
        // The token rows' line (NativeList separator, index.css): from the
        // text to the content edge, in the separator color.
        <Stack
          testID={`${testID}-line`}
          aria-hidden
          pointerEvents="none"
          position="absolute"
          top={0}
          left={TOKEN_ROW_TEXT_INSET}
          right={ROW_PADDING}
          h={1}
          bg="$borderSubdued"
        />
      ) : null}
      <Stack aria-hidden pointerEvents="none" w={ICON_SIZE} alignItems="center">
        {icon}
      </Stack>
      <XStack flex={1} minWidth={0} alignItems="center">
        <Stack
          role="button"
          tabIndex={0}
          testID={`${testID}-label`}
          flexShrink={1}
          minWidth={0}
          // Room for the focus ring around the words.
          px="$1.5"
          mx="$-1.5"
          py="$1"
          my="$-1"
          borderRadius="$2"
          focusVisibleStyle={{
            outlineColor: '$focusRing',
            outlineWidth: 2,
            outlineStyle: 'solid',
            outlineOffset: -2,
          }}
          onKeyDown={handleKeyDown}
          {...nativeActivate}
        >
          <SizableText size="$bodyLg" numberOfLines={1}>
            {label}
          </SizableText>
        </Stack>
      </XStack>
      {isTable ? (
        <>
          <Stack width="calc(100% / 3 - 12px)" alignItems="flex-start">
            {trailing}
          </Stack>
          <Stack testID={`${testID}-swap-column`} width="calc(100% / 3)" />
        </>
      ) : (
        trailing
      )}
    </XStack>
  );
}

// The first four low-value tokens as a pile of their logos. The pile always
// has four coins: a coin without a token, or whose logo is missing, stays
// plain gray.
function LowValueCoins({ tokens }: { tokens: IAccountToken[] }) {
  const near = (ICON_SIZE - 2 * COIN_SIZE - COIN_GAP) / 2;
  const far = near + COIN_SIZE + COIN_GAP;
  const slots = [
    [near, near],
    [far, near],
    [near, far],
    [far, far],
  ] as const;
  return (
    <Stack w={ICON_SIZE} h={ICON_SIZE}>
      {slots.map(([left, top], index) => {
        const logoURI = tokens[index]?.logoURI;
        return (
          <Stack
            key={index}
            testID="token-list-footer-low-value-coin"
            position="absolute"
            left={left}
            top={top}
            w={COIN_SIZE}
            h={COIN_SIZE}
            borderRadius="$full"
            bg="$bgStrong"
          >
            {logoURI ? (
              <Image
                size={COIN_SIZE}
                borderRadius="$full"
                source={{ uri: logoURI }}
                fallback={<Stack w={COIN_SIZE} h={COIN_SIZE} />}
              />
            ) : null}
          </Stack>
        );
      })}
    </Stack>
  );
}

// Risky tokens are set aside: a shield in the red of the risk assets page's
// notice, never the tokens' own logos (they often copy real ones).
function RiskIcon() {
  return (
    <Stack
      w={ICON_SIZE}
      h={ICON_SIZE}
      borderRadius="$full"
      bg="$bgCritical"
      alignItems="center"
      justifyContent="center"
    >
      <Icon name="ShieldExclamationSolid" size="$6" color="$iconCritical" />
    </Stack>
  );
}

// An empty coin to put a token in.
function AddTokenIcon() {
  return (
    <Stack
      w={ICON_SIZE}
      h={ICON_SIZE}
      borderRadius="$full"
      borderWidth={1.5}
      borderStyle="dashed"
      borderColor="$borderStrong"
      alignItems="center"
      justifyContent="center"
    >
      <Icon name="PlusLargeOutline" size="$5" color="$iconSubdued" />
    </Stack>
  );
}

export type ITokenListFooterRowsProps = {
  // `table` beside the desktop / web token table, `list` on small screens.
  layout?: ITokenListFooterRowsLayout;
  lowValue?: {
    tokens: IAccountToken[];
    count: number;
    total?: string;
    // Under one cent the total reads as the folding rule, so it is left out.
    showTotal: boolean;
    onPress: () => void;
  };
  risky?: { count: number; onPress: () => void };
  addToken?: { onPress: () => void };
  // Table rows have a line between them; with token rows above, the first
  // row has one too, since the last token row ends without.
  belowTokenRows?: boolean;
};

export function TokenListFooterRows({
  layout = 'table',
  lowValue,
  risky,
  addToken,
  belowTokenRows,
}: ITokenListFooterRowsProps) {
  const intl = useIntl();
  const isTable = layout === 'table';
  return (
    <YStack>
      {lowValue ? (
        <FooterRow
          testID="token-list-footer-low-value-btn"
          isTable={isTable}
          icon={<LowValueCoins tokens={lowValue.tokens} />}
          lineAbove={belowTokenRows}
          label={intl.formatMessage(
            { id: ETranslations.low_value_assets_count__title },
            { number: lowValue.count },
          )}
          trailing={
            lowValue.showTotal ? (
              <Currency
                size="$bodyLg"
                color="$textSubdued"
                formatter="value"
                sourceCurrency="usd"
                hideValue
                numberOfLines={1}
              >
                {lowValue.total}
              </Currency>
            ) : null
          }
          onPress={lowValue.onPress}
        />
      ) : null}
      {risky ? (
        <FooterRow
          testID="token-list-footer-risky-btn"
          isTable={isTable}
          icon={<RiskIcon />}
          lineAbove={belowTokenRows || !!lowValue}
          label={intl.formatMessage(
            { id: ETranslations.risk_assets_count__title },
            { number: risky.count },
          )}
          onPress={risky.onPress}
        />
      ) : null}
      {addToken ? (
        <FooterRow
          testID="token-list-footer-add-token-btn"
          isTable={isTable}
          icon={<AddTokenIcon />}
          lineAbove={belowTokenRows || !!lowValue || !!risky}
          label={intl.formatMessage({ id: ETranslations.add_token_label })}
          onPress={addToken.onPress}
        />
      ) : null}
    </YStack>
  );
}
