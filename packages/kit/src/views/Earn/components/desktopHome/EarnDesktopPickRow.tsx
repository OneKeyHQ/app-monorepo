import { useReducedMotion } from 'react-native-reanimated';

import { Icon, Stack, Tooltip } from '@onekeyhq/components';

import { ANIMATE_ONLY_BG_COLOR } from './earnDesktopColorEase';
import {
  SurfaceToken,
  buildKeyboardPressProps,
  usePressableSurface,
} from './earnDesktopPressable';

import type { IEarnDesktopSurface } from './useEarnDesktopSurfaces';

// The colors ListItem shows at rest, hovered and pressed, as opaque grays: the
// ring around a network's badge takes them, and stays hidden
const ROW_SURFACES = {
  rest: '$bgApp',
  hover: '$gray3',
  press: '$gray4',
} as const satisfies Record<string, IEarnDesktopSurface>;

// The pick keeps its fill under the pointer
const PICKED_FILL = {
  bg: '$bgActive',
  hoverStyle: { bg: '$bgActive' },
} as const;

const HOVER_MOTION = {
  transition: 'quick',
  animateOnly: ANIMATE_ONLY_BG_COLOR,
} as const;

/** Between two rows, so the fill of one never touches the next */
export const EARN_PICK_ROW_GAP = '$1';

/**
 * A choice in the list beside a form, on the app's ListItem as the token list
 * has its rows: flat, so a row not picked never reads as switched off, and the
 * one picked told by its fill and its check (OK-68932). `rowProps` go on the
 * ListItem; `surface` is the color it shows, for the rings of the logos on it
 */
export function useEarnPickRow({
  isPicked = false,
  onPress,
  onHoverIn,
}: {
  isPicked?: boolean;
  /** Unset, the row can't be pressed */
  onPress?: () => void;
  onHoverIn?: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const { surface, handlers } = usePressableSurface(
    Boolean(onPress),
    ROW_SURFACES,
  );
  return {
    surface: isPicked ? ROW_SURFACES.press : surface,
    rowProps: {
      // The column the list is in has the inset
      mx: '$0',
      userSelect: 'none',
      cursor: onPress ? 'pointer' : undefined,
      onPress,
      ...handlers,
      onHoverIn: () => {
        handlers?.onHoverIn();
        onHoverIn?.();
      },
      ...(isPicked ? PICKED_FILL : undefined),
      ...(reduceMotion ? undefined : HOVER_MOTION),
      ...buildKeyboardPressProps(onPress, -2),
    } as const,
  };
}

/** The picked row's check. The others keep its place, so the figures line up */
export function EarnPickCheck({ isPicked }: { isPicked: boolean }) {
  return isPicked ? (
    <Icon
      name="CheckLargeOutline"
      size="$5"
      color="$iconActive"
      flexShrink={0}
    />
  ) : (
    <Stack w="$5" h="$5" flexShrink={0} />
  );
}

/**
 * A protocol's or a market's square logo with its network on the corner, named
 * where it is pointed at. The ring around the network takes the color of the
 * row under it (EarnDesktopSurfaceProvider)
 */
export function EarnProtocolLogo({
  logoURI,
  networkId,
  networkName,
}: {
  logoURI?: string;
  networkId: string;
  networkName?: string;
}) {
  const logo = (
    <Stack flexShrink={0} aria-label={networkName}>
      <SurfaceToken
        size="md"
        borderRadius="$2"
        tokenImageUri={logoURI}
        networkId={networkId}
      />
    </Stack>
  );
  return networkName ? (
    <Tooltip placement="top" renderContent={networkName} renderTrigger={logo} />
  ) : (
    logo
  );
}
