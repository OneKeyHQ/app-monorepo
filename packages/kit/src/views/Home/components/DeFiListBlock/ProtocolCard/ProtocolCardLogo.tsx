// 32px logos. Whatever overlaps a logo is cut out of it rather than ringed, so
// the gap shows what is behind (the bar, its hover, the dark theme). Web only:
// the cut-out is a CSS mask.
import type { CSSProperties } from 'react';

import { Stack } from '@onekeyhq/components';
import { NetworkAvatar } from '@onekeyhq/kit/src/components/NetworkAvatar';
import { Token } from '@onekeyhq/kit/src/components/Token';

function cutout(center: number, radius: number): CSSProperties {
  const mask = `radial-gradient(circle at ${center}px ${center}px, transparent ${radius}px, #000 ${radius + 0.5}px)`;
  return { maskImage: mask, WebkitMaskImage: mask };
}

// The 16px badge ends 2px past the logo's bottom-right corner.
const BADGE_CUTOUT = cutout(26, 10);
// The second 20px logo of a pair fills the box's bottom-right corner.
const PAIR_CUTOUT = cutout(22, 11.5);

export function ProtocolCardLogo({
  logo,
  networkId,
  showNetwork,
}: {
  logo?: string;
  networkId?: string;
  showNetwork?: boolean;
}) {
  const withBadge = Boolean(showNetwork && networkId);
  return (
    <Stack width={32} height={32} flexShrink={0} position="relative">
      <Stack
        width={32}
        height={32}
        borderRadius="$full"
        overflow="hidden"
        bg="$bgApp"
        style={withBadge ? BADGE_CUTOUT : undefined}
      >
        <Token size="md" tokenImageUri={logo} />
      </Stack>
      {withBadge ? (
        <Stack position="absolute" right={-2} bottom={-2}>
          <NetworkAvatar networkId={networkId} size="$4" />
        </Stack>
      ) : null}
    </Stack>
  );
}

// Two logos on the diagonal of the same 32px box.
export function ProtocolCardLogoPair({
  logos,
}: {
  logos: { logo?: string; symbol?: string }[];
}) {
  return (
    <Stack width={32} height={32} flexShrink={0} position="relative">
      <Stack position="absolute" left={0} top={0} style={PAIR_CUTOUT}>
        <Token
          size="xs"
          tokenImageUri={logos[0]?.logo}
          symbol={logos[0]?.symbol}
          bg="$bgStrong"
        />
      </Stack>
      <Stack position="absolute" left={12} top={12}>
        <Token
          size="xs"
          tokenImageUri={logos[1]?.logo}
          symbol={logos[1]?.symbol}
          bg="$bgStrong"
        />
      </Stack>
    </Stack>
  );
}
