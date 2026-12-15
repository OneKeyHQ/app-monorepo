import { useState } from 'react';

import {
  Button,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';

import { EarnEmptyFrame, EarnEmptyPlaceholder } from '../EarnListEmptyState';

/**
 * The list a state stands in for, drawn as its rows' outlines: token rows
 * (a logo, a name, a figure), protocol rows (two lines each side), My
 * portfolio's group rows (a small logo, a name, a figure and a chevron), or a
 * loan card's position cards (P190)
 */
export type IEarnEmptyStateGhost = 'token' | 'protocol' | 'group' | 'card';

export type IEarnEmptyStateAction = {
  label: string;
  /** May read again: the button waits while it does */
  onPress: () => void | Promise<void>;
  testID?: string;
};

type IGhostRowShape = {
  logo: number;
  height: number;
  /** [width, height] of each bar on the start and the end side */
  start: [number, number][];
  end: [number, number][];
  chevron?: boolean;
};

// The design's outlines (_src/p-home.mjs GHOST)
const GHOST_ROWS: Record<
  Exclude<IEarnEmptyStateGhost, 'card'>,
  IGhostRowShape
> = {
  token: { logo: 32, height: 56, start: [[60, 12]], end: [[92, 12]] },
  protocol: {
    logo: 32,
    height: 60,
    start: [
      [64, 12],
      [108, 10],
    ],
    end: [
      [60, 12],
      [84, 10],
    ],
  },
  group: {
    logo: 24,
    height: 56,
    start: [[72, 12]],
    end: [[48, 12]],
    chevron: true,
  },
};
// Each row a little longer or shorter than the one above
const ROW_FACTORS = [1, 0.78, 0.9];

function GhostBars({
  bars,
  factor,
  align,
}: {
  bars: [number, number][];
  factor: number;
  align: 'flex-start' | 'flex-end';
}) {
  return (
    <YStack ai={align} gap="$2">
      {bars.map(([width, height], index) => (
        <EarnEmptyPlaceholder
          key={index}
          width={Math.round(width * factor)}
          height={height}
        />
      ))}
    </YStack>
  );
}

function GhostRow({ shape, index }: { shape: IGhostRowShape; index: number }) {
  return (
    <XStack ai="center" gap="$3" h={shape.height} px="$1">
      <EarnEmptyPlaceholder width={shape.logo} height={shape.logo} />
      <Stack flex={1}>
        <GhostBars
          bars={shape.start}
          factor={ROW_FACTORS[index % ROW_FACTORS.length]}
          align="flex-start"
        />
      </Stack>
      <GhostBars
        bars={shape.end}
        factor={ROW_FACTORS[(index + 1) % ROW_FACTORS.length]}
        align="flex-end"
      />
      {shape.chevron ? <EarnEmptyPlaceholder width={12} height={12} /> : null}
    </XStack>
  );
}

// A loan card's position card: its badge, name and figure, then a token row
const GHOST_CARD_WIDTHS = [
  { name: 34, token: 44 },
  { name: 30, token: 56 },
];

function GhostCard({ index }: { index: number }) {
  const widths = GHOST_CARD_WIDTHS[index % GHOST_CARD_WIDTHS.length];
  return (
    <YStack bg="$bgSubdued" borderRadius="$4" p="$4" mb="$2">
      <XStack ai="center" gap="$3" h={20}>
        <EarnEmptyPlaceholder width={56} height={18} />
        <EarnEmptyPlaceholder width={widths.name} />
        <Stack flex={1} />
        <EarnEmptyPlaceholder width={64} />
      </XStack>
      <XStack ai="center" gap="$3" h={40} mt="$4">
        <EarnEmptyPlaceholder width={32} height={32} />
        <Stack flex={1}>
          <EarnEmptyPlaceholder width={widths.token} />
        </Stack>
        <YStack ai="flex-end" gap="$2">
          <EarnEmptyPlaceholder width={40} />
          <EarnEmptyPlaceholder width={72} height={10} />
        </YStack>
      </XStack>
    </YStack>
  );
}

function ghostOf(ghost: IEarnEmptyStateGhost, rows: number) {
  if (ghost === 'card') {
    return Array.from({ length: rows }, (_, index) => (
      <GhostCard key={index} index={index} />
    ));
  }
  const shape = GHOST_ROWS[ghost];
  return Array.from({ length: rows }, (_, index) => (
    <GhostRow key={index} shape={shape} index={index} />
  ));
}

/**
 * An empty or failed list in the phone design (dev-doc §3.8): the list's own
 * rows fade out where its rows would be, then the line that says why, a
 * second line where one helps, and a button only where it does something
 * (Retry, Clear). My portfolio's empty list (P157), Paid rewards (P156) and
 * a loan card that failed to load (P190) use it; the home's lists follow
 * (P192, P475, P482). The list's own header and filters stay above it
 */
export function EarnEmptyState({
  ghost = 'token',
  rows,
  title,
  description,
  action,
  testID,
}: {
  ghost?: IEarnEmptyStateGhost;
  /** How many outlines; three rows or two cards by default */
  rows?: number;
  title: string;
  description?: string;
  action?: IEarnEmptyStateAction;
  testID?: string;
}) {
  const [isPending, setIsPending] = useState(false);
  const handlePress = action
    ? async () => {
        setIsPending(true);
        try {
          await action.onPress();
        } finally {
          setIsPending(false);
        }
      }
    : undefined;
  const footer =
    description || action ? (
      <YStack ai="center" gap="$4">
        {description ? (
          <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
            {description}
          </SizableText>
        ) : null}
        {action && handlePress ? (
          <Button
            testID={action.testID}
            size="medium"
            variant="secondary"
            loading={isPending}
            onPress={handlePress}
          >
            {action.label}
          </Button>
        ) : null}
      </YStack>
    ) : undefined;
  return (
    <EarnEmptyFrame
      testID={testID}
      ghost={ghostOf(ghost, rows ?? (ghost === 'card' ? 2 : 3))}
      title={title}
      action={footer}
    />
  );
}
