import { SizableText, Stack, XStack } from '@onekeyhq/components';
import type { ColorTokens } from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';

import type { IEarnDesktopLoanAsset } from './earnDesktopHome.utils';

const LOGOS_SHOWN = 4;
// Short of room, the logos that don't fit go to a second line, out of sight:
// each shows whole or not at all
const DROPS_TO_FIT = {
  h: '$6',
  flexShrink: 1,
  minWidth: 0,
  flexWrap: 'wrap',
  jc: 'flex-end',
  overflow: 'hidden',
} as const;

/**
 * A position's assets, overlapping, the first on top: what backs its loans,
 * or what it borrows. Each logo is ringed in the surface it sits on, so the
 * overlap reads as a cut rather than a border
 */
export function EarnLoanAssetLogos({
  assets,
  ringColor = '$bgApp',
  dropsToFit = false,
}: {
  assets: IEarnDesktopLoanAsset[];
  ringColor?: ColorTokens;
  /** In a table's column: the figure beside the logos keeps its width */
  dropsToFit?: boolean;
}) {
  if (!assets.length) {
    return null;
  }
  const shown = assets.slice(0, LOGOS_SHOWN);
  return (
    <XStack ai="center" {...(dropsToFit ? DROPS_TO_FIT : undefined)}>
      {/* Holds the first line, so the first logo can drop out as well */}
      {dropsToFit ? <Stack w={0} h="$6" /> : null}
      {shown.map((asset, index) => (
        <Stack
          key={asset.symbol}
          ml={index ? '$-1.5' : undefined}
          zIndex={shown.length - index}
          borderRadius="$full"
          borderWidth={2}
          borderColor={ringColor}
        >
          <Token size="xs" tokenImageUri={asset.logoURI} />
        </Stack>
      ))}
      {assets.length > LOGOS_SHOWN ? (
        <SizableText size="$bodySm" color="$textSubdued" ml="$1">
          {`+${assets.length - LOGOS_SHOWN}`}
        </SizableText>
      ) : null}
    </XStack>
  );
}
