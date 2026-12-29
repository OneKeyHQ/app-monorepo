import type { ReactNode } from 'react';

import { Popover, SizableText, XStack, YStack } from '@onekeyhq/components';
import type { IKeyOfIcons } from '@onekeyhq/components';

import { OfferMark } from '../EarnRouterOffer';

import type { IOfferMarkTone } from '../EarnRouterOffer';

export type IEarnOfferMarksTargetItem = {
  key: string;
  label: string;
  icon?: IKeyOfIcons;
  imageUri?: string;
  tone?: IOfferMarkTone;
};

// A tap target 44 pt tall, as the phone design asks of every control
const MARKS_TARGET_HEIGHT = 44;

/**
 * The marks after an offer's name in the phone design: one tap target that
 * lists what each mark stands for (P417), the wait's hourglass by the wait
 * itself (P494). Tapping it never picks the offer under it
 */
export function EarnOfferMarksTarget({
  title,
  items,
  children,
  testID,
}: {
  // The offer's name, over the list
  title: string;
  items: IEarnOfferMarksTargetItem[];
  // The marks as drawn after the name
  children: ReactNode;
  testID?: string;
}) {
  return (
    <Popover
      title={title}
      placement="bottom-start"
      renderTrigger={
        <XStack
          testID={testID}
          role="button"
          aria-label={items.map((item) => item.label).join(', ')}
          minHeight={MARKS_TARGET_HEIGHT}
          ai="center"
          flexShrink={0}
        >
          {children}
        </XStack>
      }
      renderContent={
        <YStack
          testID={testID ? `${testID}-list` : undefined}
          px="$5"
          py="$4"
          gap="$3"
        >
          {items.map((item) => (
            <XStack key={item.key} ai="center" gap="$3">
              <OfferMark
                label={item.label}
                icon={item.icon}
                imageUri={item.imageUri}
                tone={item.tone}
              />
              <SizableText size="$bodyLg">{item.label}</SizableText>
            </XStack>
          ))}
        </YStack>
      }
    />
  );
}
