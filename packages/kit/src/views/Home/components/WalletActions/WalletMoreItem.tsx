import type { ReactNode } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
} from 'react';

import type { IActionListItemProps } from '@onekeyhq/components';
import {
  ActionList,
  Icon,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IWalletMoreItemKey } from '@onekeyhq/shared/src/logger/scopes/wallet/scenes/walletMore';

import { RiskApprovalsDot } from './RiskApprovalsDot';

// Explicit widths: some items sit inside a selector trigger wrapper, where a
// percentage or flex width would collapse. `isRow`: the only tile of its row,
// laid out as a low full-width bar.
export type IWalletMoreTileFrame = { width: number; isRow: boolean };

// Set by the grid layout only; without it, items are ActionList rows.
export const WalletMoreGridContext = createContext<Map<
  string,
  IWalletMoreTileFrame
> | null>(null);

// Set by the menu around each entry: its key, and how its item reports that it
// is on screen.
export const WalletMoreEntryContext = createContext<{
  entryKey?: IWalletMoreItemKey;
  register?: (key: IWalletMoreItemKey) => () => void;
}>({});

export type IWalletMoreItemProps = IActionListItemProps & {
  onClose: () => void | Promise<void>;
  // A shorter label for the tile, when the row label is too long for it.
  tileLabel?: string;
  // A Prime feature: users without access see a small Prime glyph,
  // members none.
  isPrimeFeature?: boolean;
  hasPrimeAccess?: boolean;
  showDot?: boolean;
  dotTestID?: string;
};

const noopClose = () => {};

const TILE_PRESS_STYLE = { bg: '$bgStrongActive' } as const;

// Quieter than the entry's own icon: it repeats on every Prime entry.
function WalletMorePrimeMark({ itemTestID }: { itemTestID?: string }) {
  return (
    <Icon
      name="PrimeOutline"
      size="$4"
      color="$iconDisabled"
      testID={itemTestID ? `${itemTestID}-prime-mark` : undefined}
    />
  );
}

function WalletMoreGridTile({
  icon,
  label,
  onPress,
  onClose,
  disabled,
  allowPressWhenDisabled,
  testID,
  trackID,
  showPrimeMark,
  showDot,
  dotTestID,
}: IWalletMoreItemProps & { showPrimeMark: boolean }) {
  const { entryKey } = useContext(WalletMoreEntryContext);
  const frame = useContext(WalletMoreGridContext)?.get(entryKey ?? '');
  const isRow = Boolean(frame?.isRow);
  const pressable = !disabled || allowPressWhenDisabled;
  const handlePress = useCallback(async () => {
    const trackingId = trackID || testID;
    if (trackingId) {
      defaultLogger.ui.button.click({ trackId: trackingId });
    }
    await onPress?.(onClose);
    if (!onPress?.length) {
      void onClose?.();
    }
  }, [onClose, onPress, testID, trackID]);

  const iconNode = icon ? (
    // Glyphs leave about 3pt of air in their 24pt box; pull the box out so the
    // strokes, not the box, line up with the label.
    <Icon name={icon} size="$6" color="$text" ml={-2} />
  ) : null;
  const labelNode = (
    <SizableText
      size="$bodyMdMedium"
      color="$text"
      // Three lines: several languages do not fit most labels in two.
      numberOfLines={isRow ? 1 : 3}
      flexShrink={1}
      flexGrow={isRow ? 1 : undefined}
      // A little more room for long words before they break.
      mr={isRow ? undefined : '$-1'}
    >
      {label}
    </SizableText>
  );
  let markNode: ReactNode = null;
  if (showPrimeMark) {
    markNode = <WalletMorePrimeMark itemTestID={testID} />;
  } else if (showDot) {
    // The margin stands in for the air around the Prime glyph in its box, so
    // dot and mark sit at the same distance from the corner.
    markNode = (
      <RiskApprovalsDot
        w="$2"
        h="$2"
        m="$0.5"
        borderWidth={0}
        testID={dotTestID}
      />
    );
  }

  const Container = isRow ? XStack : YStack;
  return (
    <Container
      testID={testID}
      width={frame?.width}
      minHeight={isRow ? 52 : 96}
      p="$3"
      // The last line's descender space adds to the padding below the label;
      // take some back so the space above the icon and below the label match.
      pb={isRow ? undefined : '$2.5'}
      gap={isRow ? '$3' : '$2'}
      alignItems={isRow ? 'center' : undefined}
      justifyContent={isRow ? undefined : 'space-between'}
      bg="$bgStrong"
      borderRadius="$4"
      borderCurve="continuous"
      opacity={disabled ? 0.5 : 1}
      pressStyle={pressable ? TILE_PRESS_STYLE : undefined}
      onPress={pressable ? handlePress : undefined}
      role="button"
      aria-label={label}
      aria-disabled={disabled && !allowPressWhenDisabled}
      userSelect="none"
    >
      {isRow ? (
        <>
          {iconNode}
          {labelNode}
          {markNode}
        </>
      ) : (
        <>
          {/* The mark sits in the corner, its top level with the icon's. */}
          <XStack justifyContent="space-between" alignItems="flex-start">
            {iconNode}
            {markNode}
          </XStack>
          {labelNode}
        </>
      )}
    </Container>
  );
}

// One entry of the Wallet More menu: an ActionList row, or a tile in the grid
// layout.
export function WalletMoreItem({
  isPrimeFeature,
  hasPrimeAccess,
  showDot,
  dotTestID,
  tileLabel,
  extra,
  onPress,
  ...restProps
}: IWalletMoreItemProps) {
  const isGrid = useContext(WalletMoreGridContext) !== null;
  const { entryKey, register } = useContext(WalletMoreEntryContext);
  // Before paint, so rows and dividers are right in the first visible frame.
  useLayoutEffect(
    () => (entryKey ? register?.(entryKey) : undefined),
    [entryKey, register],
  );
  const handlePress = useMemo(() => {
    const report = () => {
      if (entryKey) {
        defaultLogger.wallet.walletMore.walletMoreItemClicked({
          item: entryKey,
          isPrimeFeature: Boolean(isPrimeFeature),
          hasPrimeAccess: isPrimeFeature ? Boolean(hasPrimeAccess) : undefined,
        });
      }
    };
    // Same arity as onPress: the menu closes by itself unless onPress takes
    // the close callback.
    if (onPress?.length) {
      return (close: () => void) => {
        report();
        return onPress(close);
      };
    }
    return () => {
      report();
      return onPress?.(noopClose);
    };
  }, [entryKey, hasPrimeAccess, isPrimeFeature, onPress]);
  const props = { ...restProps, onPress: handlePress };
  const showPrimeMark = Boolean(isPrimeFeature && !hasPrimeAccess);
  if (isGrid) {
    return (
      <WalletMoreGridTile
        {...props}
        label={tileLabel ?? props.label}
        showPrimeMark={showPrimeMark}
        showDot={showDot}
        dotTestID={dotTestID}
      />
    );
  }
  let resolvedExtra = extra;
  if (showDot) {
    resolvedExtra = (
      <RiskApprovalsDot
        w="$2"
        h="$2"
        // Centered under the 16pt Prime glyphs of the other rows.
        mr="$1"
        borderWidth={0}
        testID={dotTestID}
      />
    );
  } else if (showPrimeMark) {
    // A glyph, not the badge: with several Prime rows the badges would be the
    // loudest thing in the menu.
    resolvedExtra = <WalletMorePrimeMark itemTestID={props.testID} />;
  }
  return <ActionList.Item {...props} extra={resolvedExtra} />;
}
