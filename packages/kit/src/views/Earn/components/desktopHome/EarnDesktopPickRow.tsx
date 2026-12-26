import { Icon, Stack, Tooltip } from '@onekeyhq/components';

import { SurfaceToken, usePressableSurface } from './earnDesktopPressable';

import type { IEarnDesktopSurface } from './useEarnDesktopSurfaces';

// Nothing at rest, a step under the pointer and one more for the row picked.
// They are opaque, so the ring around a network's badge stays hidden
const ROW_SURFACES = {
  rest: '$bgApp',
  hover: '$gray3',
  press: '$gray4',
} as const satisfies Record<string, IEarnDesktopSurface>;

/** Between two rows, so the fill of one never touches the next */
export const EARN_PICK_ROW_GAP = '$1';

/**
 * A choice in the list beside a form, as the token list has its rows: flat, so
 * a row not picked never reads as switched off, and the one picked told by its
 * fill and its check (OK-68932). `surface` is the color the row shows, for the
 * rings of the logos on it
 */
export function useEarnPickRow({
  isPicked,
  isPressable,
}: {
  isPicked: boolean;
  isPressable: boolean;
}) {
  const { surface: pointed, handlers } = usePressableSurface(
    isPressable,
    ROW_SURFACES,
  );
  const surface = isPicked ? ROW_SURFACES.press : pointed;
  return {
    surface,
    bg: surface === ROW_SURFACES.rest ? undefined : surface,
    handlers,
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
