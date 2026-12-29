import type { ReactNode } from 'react';

import { uniqBy } from 'lodash';

import { SizableText, XStack, YStack } from '@onekeyhq/components';
import type { IColorTokens } from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import type {
  ICheckAmountAlert,
  IEarnText,
} from '@onekeyhq/shared/types/staking';

import { EarnText, resolveEarnAlertType } from '../ProtocolDetails/EarnText';

// As the form's figures dim while new ones are on their way
const HELD_OPACITY = 0.4;

/** A server tip or alert type as the color of the line or row it is on */
export function getWithdrawLineColor(type?: string): IColorTokens {
  switch (resolveEarnAlertType(type, 'info')) {
    case 'critical':
      return '$textCritical';
    case 'warning':
      return '$textCaution';
    case 'success':
      return '$textSuccess';
    default:
      return '$textSubdued';
  }
}

/**
 * An amount check alert as one line: the first text that says something
 * leads, the rest follow under it; one that comes twice shows once
 */
export function getCheckAmountAlertLine({
  type,
  title,
  text,
  description,
}: ICheckAmountAlert) {
  const [heading, ...body] = uniqBy(
    [title, text, description].filter((item): item is IEarnText =>
      Boolean(item?.text),
    ),
    'text',
  );
  return heading ? { type, text: heading, description: body } : undefined;
}

/**
 * A problem or a note in the withdraw form, written under what it concerns
 * rather than in a banner (WD-16): its words, the lines under them, and its
 * action as a small button at the end
 */
export function WithdrawFormLine({
  type,
  text,
  description,
  action,
  isHeld = false,
  testID,
}: {
  // A server tip or alert type, or the form's own ('critical', 'warning')
  type?: string;
  // The last answer's line, kept while the next answer is on its way: dimmed
  // as the figures under it are, rather than gone and back
  isHeld?: boolean;
  // The form's own words, or the server's
  text: string | IEarnText;
  description?: IEarnText | IEarnText[];
  action?: ReactNode;
  testID?: string;
}) {
  const color = getWithdrawLineColor(type);
  let descriptions: IEarnText[] = [];
  if (Array.isArray(description)) {
    descriptions = description;
  } else if (description) {
    descriptions = [description];
  }
  return (
    <XStack
      testID={testID}
      ai="center"
      gap="$3"
      opacity={isHeld ? HELD_OPACITY : 1}
      // From the first render, held or not: a view that takes a transition
      // later takes more hooks with it
      transition="quick"
      animateOnly={ANIMATE_ONLY_OPACITY}
    >
      <YStack flex={1} minWidth={0} gap="$1">
        {typeof text === 'string' ? (
          <SizableText size="$bodyMd" color={color}>
            {text}
          </SizableText>
        ) : (
          <EarnText text={text} size="$bodyMd" color={color} />
        )}
        {descriptions.map((item, index) => (
          <EarnText
            key={index}
            text={item}
            size="$bodySm"
            color="$textSubdued"
          />
        ))}
      </YStack>
      {action ? <XStack flexShrink={0}>{action}</XStack> : null}
    </XStack>
  );
}
