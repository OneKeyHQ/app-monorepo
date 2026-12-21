import { parseEditedAmount } from './amountEditor';

export function sanitizeAmountInputText(text: string): string | undefined {
  return parseEditedAmount(text)?.replace(/^0+(?=\d)/, '');
}

export type IAmountInputCharacter = {
  id: number;
  char: string;
  entering: boolean;
};

export type IAmountInputCharacters = {
  text: string;
  characters: IAmountInputCharacter[];
  nextId: number;
};

export function createAmountInputCharacters(
  text: string,
): IAmountInputCharacters {
  return {
    text,
    characters: Array.from(text, (char, id) => ({ id, char, entering: false })),
    nextId: text.length,
  };
}

// Preserve the untouched prefix/suffix when inserting, deleting or replacing
// text. Numeric place-value keys would animate every digit while typing "12".
export function updateAmountInputCharacters(
  previous: IAmountInputCharacters,
  text: string,
): IAmountInputCharacters {
  let start = 0;
  while (
    start < previous.text.length &&
    start < text.length &&
    previous.text[start] === text[start]
  )
    start += 1;
  let end = 0;
  while (
    end < previous.text.length - start &&
    end < text.length - start &&
    previous.text[previous.text.length - end - 1] ===
      text[text.length - end - 1]
  )
    end += 1;
  let nextId = previous.nextId;
  const inserted = Array.from(text.slice(start, text.length - end), (char) => {
    const character = { id: nextId, char, entering: true };
    nextId += 1;
    return character;
  });
  return {
    text,
    nextId,
    characters: [
      ...previous.characters.slice(0, start),
      ...inserted,
      ...(end ? previous.characters.slice(-end) : []),
    ],
  };
}

export const estimateTextWidthPx = (text: string, fontSize: number) => {
  let width = 0;
  for (const char of text) {
    if (/[0-9]/.test(char)) {
      width += fontSize * 0.58;
    } else if (/[A-Z]/.test(char)) {
      width += fontSize * 0.62;
    } else if (/[a-z]/.test(char)) {
      width += fontSize * 0.52;
    } else if (char === ' ') {
      width += fontSize * 0.28;
    } else if (['.', ',', ':', ';'].includes(char)) {
      width += fontSize * 0.24;
    } else if (['+', '-'].includes(char)) {
      width += fontSize * 0.34;
    } else if (['$', '€', '¥', '£', '₹', '₿', 'Ξ'].includes(char)) {
      width += fontSize * 0.44;
    } else if (['(', ')', '[', ']'].includes(char)) {
      width += fontSize * 0.36;
    } else {
      width += fontSize * 0.56;
    }
  }
  return width;
};
