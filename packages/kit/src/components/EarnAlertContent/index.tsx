import { uniqBy } from 'lodash';

import type { INoticeType, ISizableTextProps } from '@onekeyhq/components';
import type { IHyperlinkTextProps } from '@onekeyhq/kit/src/components/HyperlinkText';
import { FormatHyperlinkText } from '@onekeyhq/kit/src/components/HyperlinkText';
import type {
  ICheckAmountAlert,
  IEarnText,
} from '@onekeyhq/shared/types/staking';

export function EarnText({
  text,
  ...localTextProps
}: { text?: IEarnText } & IHyperlinkTextProps) {
  const { text: textString, ...remoteTextProps } = text || {};
  return text ? (
    // Dashboard edits this copy in a textarea, so it can carry real newlines.
    // React Native honours them; the web/desktop DOM collapses them into a
    // space unless white-space says otherwise (OK-61338). Declared before the
    // spreads so a caller can still override it.
    <FormatHyperlinkText
      whiteSpace="pre-line"
      {...localTextProps}
      {...remoteTextProps}
    >
      {textString}
    </FormatHyperlinkText>
  ) : null;
}

const EARN_ALERT_TYPES = new Map<string | undefined, INoticeType>([
  ['info', 'info'],
  ['warning', 'warning'],
  ['critical', 'critical'],
  ['success', 'success'],
  ['default', 'default'],
  ['danger', 'critical'],
  ['caution', 'critical'],
]);

// Server-driven tip/alert color: map the string `type` (EAlertType, e.g.
// Spark's info banner for a liquidity request vs warning for the blocked range)
// onto the Notice's INoticeType. Falls back to 'warning' for legacy tips
// that don't set a type.
export function resolveEarnAlertType(
  type?: string,
  fallback: INoticeType = 'warning',
): INoticeType {
  return EARN_ALERT_TYPES.get(type) ?? fallback;
}

// The tags FormatHyperlinkText draws, and what a link or an action points to.
const MARKUP = /<(?:url|urlInApp|action)>[^<]*|<[^>]*>/g;

const SUBSCRIPT_DIGITS = '₀₁₂₃₄₅₆₇₈₉';
const SUBSCRIPTS = /<subscripts>(\d+)<\/subscripts>/g;

/**
 * An amount where only a string can go (a window's title, words read aloud):
 * "0.0<subscripts>7</subscripts>918" keeps its count of zeros, as subscript
 * digits. With the tag only taken out it would read 0.07918, another amount.
 */
export function getEarnAmountPlainText(text: string) {
  return text.replace(SUBSCRIPTS, (_, digits: string) =>
    Array.from(digits, (digit) => SUBSCRIPT_DIGITS.charAt(Number(digit))).join(
      '',
    ),
  );
}

/** Server text as plain words: links keep their words and lose their target. */
export function getEarnPlainText(text?: IEarnText) {
  if (!text) return undefined;
  // Again until nothing changes, so that no tag is left that taking out another
  // one has put together.
  let plain = getEarnAmountPlainText(text.text);
  let previous;
  do {
    previous = plain;
    plain = plain.replace(MARKUP, '');
  } while (plain !== previous);
  return plain;
}

// What the amount check asks to show: the first text that says something is the
// heading, the rest are the body. One that comes twice is only shown once.
export function getCheckAmountAlertProps({
  type,
  title,
  text,
  description,
}: ICheckAmountAlert) {
  const [heading, ...body] = uniqBy(
    [title, text, description].filter((item) => item?.text),
    'text',
  );
  return {
    type: resolveEarnAlertType(type),
    announce: [heading, ...body].map(getEarnPlainText).join('\n'),
    renderTitle: (props: ISizableTextProps) => (
      <EarnText {...props} text={heading} />
    ),
    descriptionComponent: body.length
      ? body.map((item, index) => (
          <EarnText
            key={index}
            text={item}
            size="$bodyMd"
            color="$textSubdued"
          />
        ))
      : undefined,
  };
}
