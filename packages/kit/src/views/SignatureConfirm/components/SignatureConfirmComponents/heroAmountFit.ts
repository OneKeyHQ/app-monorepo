import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import type { ITokenProps } from '@onekeyhq/kit/src/components/Token';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { FontSizeTokens, SizeTokens } from 'tamagui';

// The new page's amounts step down together until each fits on one line: one amount 40, 32, 28; several 28, 24, 20. Past
// the last step the symbol takes its own line, so a number is never cut. History's amount takes the single steps (S8.1).
// An amount that can be edited has its pencil about six tenths of its size (24, 20, 18; 18, 16, 16), so the pencil
// reads as the amount's at every size rather than shrinking beside a large one.
export const HERO_AMOUNT_STEPS: Record<
  'single' | 'several',
  {
    size: FontSizeTokens;
    lineHeight: number;
    tokenSize: NonNullable<ITokenProps['size']>;
    editIconSize: SizeTokens;
  }[]
> = {
  single: [
    {
      size: '$heading5xl',
      lineHeight: 48,
      tokenSize: 'xl',
      editIconSize: '$6',
    },
    {
      size: '$heading4xl',
      lineHeight: 40,
      tokenSize: 'lg',
      editIconSize: '$5',
    },
    {
      size: '$heading3xl',
      lineHeight: 36,
      tokenSize: 'lg',
      editIconSize: '$4.5',
    },
  ],
  several: [
    {
      size: '$heading3xl',
      lineHeight: 36,
      tokenSize: 'lg',
      editIconSize: '$4.5',
    },
    {
      size: '$heading2xl',
      lineHeight: 32,
      tokenSize: 'lg',
      editIconSize: '$4',
    },
    { size: '$headingXl', lineHeight: 28, tokenSize: 'lg', editIconSize: '$4' },
  ],
};
export const HERO_AMOUNT_LAST_STEP = 2;

// Reads the amount's height inside a layout effect, so it is fitted before its first frame is shown: the web reads the
// element, and the new architecture's measure answers at once.
export function readHeroAmountHeight(
  node: TamaguiElement | null,
  onHeight: (height: number) => void,
) {
  if (!node) {
    return;
  }
  if (platformEnv.isNative) {
    node.measure((_x, _y, _width, height) => onHeight(height));
    return;
  }
  onHeight((node as HTMLElement).offsetHeight);
}

// A lone NFT's name stands where an amount would, and whoever made the NFT wrote it. It shows whole up to a line more
// than real names take (a Uniswap position's: two lines in the desktop modal, three on a phone); a longer one keeps its
// start and end around an ellipsis, and the whole name is a hover (desktop) or a tap (phone) away.
export const HERO_NAME_MAX_LINES = { wide: 3, narrow: 4 } as const;

// Characters that show nothing or turn the text's direction: controls, soft hyphens, zero-width spaces and joiners, and
// the direction marks, embeddings, overrides and isolates.
const HIDDEN_CHARACTER_RANGES: [number, number][] = [
  [0x00, 0x1f],
  [0x7f, 0x9f],
  [0xad, 0xad],
  [0x06_1c, 0x06_1c],
  [0x20_0b, 0x20_0b],
  [0x20_0e, 0x20_0f],
  [0x20_2a, 0x20_2e],
  [0x20_60, 0x20_64],
  [0x20_66, 0x20_69],
  [0xfe_ff, 0xfe_ff],
];

function isHiddenCharacter(character: string) {
  const code = character.codePointAt(0) ?? 0;
  return HIDDEN_CHARACTER_RANGES.some(
    ([from, to]) => code >= from && code <= to,
  );
}

// An NFT's name as the page shows it: a break or a run of spaces reads as one space, and nothing in it can hide words or
// reorder them.
export function cleanHeroName(name: string) {
  return Array.from(name.replace(/\s+/g, ' '))
    .filter((character) => !isHiddenCharacter(character))
    .join('')
    .replace(/ {2,}/g, ' ')
    .trim();
}

const NO_BREAK_SPACE = '\u00A0';
const WORD_JOINER = '\u2060';

// A spaced dash between a name's parts stays with the part before it, so no line starts with one and reads as a minus.
export function glueHeroNameDashes(name: string) {
  return name.replace(/ ([-–—]) /g, `${NO_BREAK_SPACE}$1 `);
}

// A name of words is cut between them; one with hardly a space reads as an identifier and is cut anywhere, as an
// address is.
function isWordyName(name: string) {
  return name.split(' ').length > 3;
}

// The name kept to about `keep` characters, half from its start and half from its end around an ellipsis.
export function cutHeroNameMiddle(name: string, keep: number) {
  const characters = Array.from(name);
  if (keep >= characters.length) {
    return glueHeroNameDashes(name);
  }
  const headTarget = Math.ceil(keep / 2);
  const tailTarget = keep - headTarget;
  const slice = (start: number, end?: number) =>
    characters.slice(start, end).join('');
  if (!isWordyName(name)) {
    // Joined to its neighbors, so the ellipsis never takes a line of its own.
    return `${slice(0, headTarget)}${WORD_JOINER}…${WORD_JOINER}${slice(
      characters.length - tailTarget,
    )}`;
  }
  let headEnd = characters.lastIndexOf(' ', headTarget);
  if (headEnd <= 0) {
    headEnd = headTarget;
  }
  const tailSpace = characters.indexOf(' ', characters.length - tailTarget);
  let tailStart = tailSpace < 0 ? characters.length : tailSpace + 1;
  if (tailStart <= headEnd) {
    tailStart = headEnd + 1;
  }
  // A dash that parted the name's pieces goes with the words cut away.
  const head = slice(0, headEnd).replace(/\s*[-–—]?\s*$/, '');
  const tail = slice(tailStart).replace(/^\s*[-–—]?\s*/, '');
  return glueHeroNameDashes(tail ? `${head} … ${tail}` : `${head} …`);
}

// Whether a name's lines may be balanced: a name with hardly a space has no words to balance.
export function isBalancedHeroName(name: string) {
  return isWordyName(name);
}
