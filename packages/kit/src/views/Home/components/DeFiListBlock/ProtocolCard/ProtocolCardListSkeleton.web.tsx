// The cards' loading placeholders, in the loaded cards' boxes, so nothing moves
// when the data lands.
import { useLayoutEffect } from 'react';

import { Skeleton, Stack, XStack, YStack } from '@onekeyhq/components';

import {
  ACTION_COLUMN,
  CARD_FOLD_TOP,
  CARD_STYLE,
  CARD_VALUE_COLUMN,
  TABLE_HEADER_STYLE,
  ensureProtocolCardStyle,
} from './protocolCardStyle';

// One protocol of three rows, one of two: a typical wallet without promising
// more than it has.
const PROTOCOL_ROWS = [3, 2];

// On a background of its own, where the shared skeleton's opaque gray would
// all but disappear.
function Placeholder({ width, height }: { width: number; height: number }) {
  return (
    <Stack
      width={width}
      height={height}
      borderRadius={height / 2}
      bg="$bgStrong"
    />
  );
}

function CardSkeleton({ rows }: { rows: number }) {
  return (
    <div style={CARD_STYLE}>
      <XStack px="$4" height={56} alignItems="center" bg="$neutral2">
        <XStack flex={1} minWidth={0} gap="$3" alignItems="center">
          <Placeholder width={32} height={32} />
          <Placeholder width={96} height={16} />
        </XStack>
        <Placeholder width={72} height={16} />
        <div style={ACTION_COLUMN} />
      </XStack>
      <div data-defi-card-grid="" style={CARD_FOLD_TOP}>
        <div
          data-defi-card-part=""
          style={{ paddingTop: 12, paddingBottom: 8 }}
        >
          <XStack px="$4" height={20} alignItems="center">
            <Skeleton width={56} height={20} radius={4} />
          </XStack>
          <div
            data-defi-card-line=""
            style={{ ...TABLE_HEADER_STYLE, marginTop: 8 }}
          >
            <Placeholder width={72} height={8} />
            <Stack pl="$3">
              <Placeholder width={60} height={8} />
            </Stack>
            <div style={CARD_VALUE_COLUMN}>
              <Placeholder width={40} height={8} />
            </div>
            <div />
          </div>
          {Array.from({ length: rows }).map((_, index) => (
            <div
              // eslint-disable-next-line react/no-array-index-key
              key={index}
              data-defi-card-line=""
              style={{ height: 48, paddingLeft: 16, paddingRight: 16 }}
            >
              <XStack gap="$3" alignItems="center">
                <Skeleton width={32} height={32} radius="round" />
                <Skeleton.BodyMd w={96} />
              </XStack>
              <Stack pl="$3">
                <Skeleton.BodyMd w={72} />
              </Stack>
              <div style={CARD_VALUE_COLUMN}>
                <Skeleton.BodyMd w={48} />
              </div>
              <div />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ProtocolCardListSkeleton() {
  useLayoutEffect(ensureProtocolCardStyle, []);
  return (
    <YStack gap="$5">
      {PROTOCOL_ROWS.map((rows) => (
        <CardSkeleton key={rows} rows={rows} />
      ))}
    </YStack>
  );
}
