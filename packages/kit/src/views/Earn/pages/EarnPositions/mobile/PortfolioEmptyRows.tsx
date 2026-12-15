import { Empty, Stack, XStack, YStack } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EarnEmptyState } from '../../../components/EarnEmptyState';
import {
  EarnEmptyFrame,
  EarnEmptyPlaceholder,
} from '../../../components/EarnListEmptyState';

import { usePortfolioPhoneDesign } from './portfolioPhoneDesign';
import { usePortfolioTableLayout } from './portfolioTableLayout';

const GHOST_GROUP_WIDTHS: [number, number][] = [
  [96, 64],
  [80, 56],
  [88, 60],
];

/**
 * An empty list on My portfolio's wide layout (dev-doc §3.8): the list's
 * frame stays where it is (its stage pills, its filter), three of its group
 * rows drawn as faded outlines, then one line saying why. An action only
 * where it does something
 */
export function PortfolioEmptyRows({
  title,
  action,
  testID,
}: {
  title: string;
  action?: React.ReactNode;
  testID?: string;
}) {
  return (
    <Stack px="$5">
      <EarnEmptyFrame
        testID={testID}
        title={title}
        action={action}
        ghost={GHOST_GROUP_WIDTHS.map(([nameWidth, valueWidth]) => (
          <XStack
            key={nameWidth}
            ai="center"
            gap="$3"
            mb="$3"
            px="$5"
            py="$4"
            bg="$bgSubdued"
            borderRadius="$4"
          >
            <EarnEmptyPlaceholder width={32} height={32} />
            <YStack flex={1}>
              <EarnEmptyPlaceholder width={nameWidth} height={14} />
            </YStack>
            <EarnEmptyPlaceholder width={valueWidth} height={14} />
          </XStack>
        ))}
      />
    </Stack>
  );
}

/**
 * A rewards list with nothing in it: the wide layout's outlined cards, the
 * phone design's outlined group rows (P156), else the earlier phone layout's
 * illustration (figma 30189-10621)
 */
export function PortfolioListEmpty({
  title,
  testID = 'earn-rewards-empty',
}: {
  title: string;
  testID?: string;
}) {
  const isTableLayout = usePortfolioTableLayout();
  const isPhoneDesign = usePortfolioPhoneDesign();
  if (isTableLayout && !platformEnv.isNative) {
    return <PortfolioEmptyRows title={title} testID={testID} />;
  }
  if (isPhoneDesign) {
    return (
      <Stack px="$5">
        <EarnEmptyState ghost="group" title={title} testID={testID} />
      </Stack>
    );
  }
  return <Empty illustration="BlockCoins" title={title} />;
}
