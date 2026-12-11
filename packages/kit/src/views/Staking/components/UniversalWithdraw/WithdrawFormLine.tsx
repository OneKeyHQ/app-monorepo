import type { ReactNode } from 'react';

import { uniqBy } from 'lodash';

import { SizableText, XStack, YStack } from '@onekeyhq/components';
import type { IColorTokens } from '@onekeyhq/components';
import type {
  ICheckAmountAlert,
  IEarnText,
} from '@onekeyhq/shared/types/staking';

import { EarnText, resolveEarnAlertType } from '../ProtocolDetails/EarnText';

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
  testID,
}: {
  // A server tip or alert type, or the form's own ('critical', 'warning')
  type?: string;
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
    <XStack testID={testID} ai="center" gap="$3">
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
