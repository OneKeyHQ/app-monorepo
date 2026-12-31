// What is typed, taken as words: each has to be in the account's name, its wallet's or one of its addresses, so
// "wallet 1 13" is the thirteenth of that wallet.
import { isHiddenWallet } from './walletKind';

import type { IFound, IGroup, IPerson } from './types';

export const wordsOf = (query: string) =>
  query.trim().toLowerCase().split(/\s+/).filter(Boolean);

const has = (text: string | undefined, word: string) =>
  Boolean(text?.toLowerCase().includes(word));
// Beside another word a short one is a number or a letter of a name: some address always has it.
const forAddress = (word: string, words: string[]) =>
  words.length === 1 || word.length > 2;

type IMatch = {
  // By itself, and not only by the wallet it is in.
  own: boolean;
  // The address it was found by, where its name does not say why.
  found?: string;
};

export function matchOf(
  words: string[],
  name: string,
  wallet: string,
  addresses: Array<string | undefined>,
): IMatch | undefined {
  const inWallet = words.every((word) => has(wallet, word));
  // All in the wallet's name: that wallet is meant, and before the rest of it come the ones with the same words.
  const left = inWallet ? words : words.filter((word) => !has(wallet, word));
  const unnamed = left.filter((word) => !has(name, word));
  if (!unnamed.length) return { own: true };
  const found = unnamed.every((word) => forAddress(word, words))
    ? addresses.find((address) => unnamed.every((word) => has(address, word)))
    : undefined;
  if (found) return { own: true, found };
  return inWallet ? { own: false } : undefined;
}

const isIn = (words: string[], wallet: string) =>
  words.every((word) => has(wallet, word));

export type IBit = { text: string; hit: boolean };
const cut = (text: string, hits: boolean[], from: number, to: number) => {
  const bits: IBit[] = [];
  for (let index = from; index < to; index += 1) {
    const last = bits.at(-1);
    if (last && last.hit === hits[index]) last.text += text[index];
    else bits.push({ text: text[index], hit: hits[index] });
  }
  return bits;
};
const hitsOf = (text: string, words: string[]) => {
  const low = text.toLowerCase();
  const hits = Array.from({ length: text.length }, () => false);
  words.forEach((word) => {
    for (let at = low.indexOf(word); at >= 0; at = low.indexOf(word, at + 1)) {
      hits.fill(true, at, at + word.length);
    }
  });
  return hits;
};

// A text in what was typed and what was not.
export const bitsOf = (text: string, words: string[]) =>
  cut(text, hitsOf(text, words), 0, text.length);

const HEAD = 6;
const TAIL = 4;
// As much of what was typed as there is room for under a name: at an end, and less between the two.
const MOST = 10;
const BETWEEN = 6;
// Around what was typed, so it is seen to be in the middle of more.
const AROUND = 2;
const GAP = { text: '...', hit: false };

// An address, short as everywhere, but with what it was found by in it.
export function addressBitsOf(address: string, words: string[]): IBit[] {
  const { length } = address;
  const low = address.toLowerCase();
  const word = words
    .filter((one) => forAddress(one, words) && low.includes(one))
    .toSorted((a, b) => b.length - a.length)[0];
  const hits = hitsOf(address, word ? [word] : []);
  if (length <= MOST * 2) return cut(address, hits, 0, length);
  let head = HEAD;
  let tail = length - TAIL;
  let middle: [number, number] | undefined;
  if (word) {
    const at = low.indexOf(word);
    const end = at + word.length;
    if (at < head) head = Math.max(head, Math.min(end, MOST));
    if (end > tail) tail = Math.min(tail, Math.max(at, length - MOST));
    if (at >= HEAD && end <= length - TAIL) {
      const from = Math.max(head, at - AROUND);
      middle = [from, Math.min(tail, Math.min(end, at + BETWEEN) + AROUND)];
    }
  }
  const spans: Array<[number, number]> = [[0, head]];
  if (middle) spans.push(middle);
  spans.push([tail, length]);
  return spans.flatMap(([from, to], index) => [
    ...(index && from > spans[index - 1][1] ? [GAP] : []),
    ...cut(address, hits, from, to),
  ]);
}

// What is left of the wallets. Of a hidden one that is closed only itself can be found, by its name.
export function searchIn(
  groups: IGroup[] | undefined,
  query: string,
  addresses: Record<string, string[]> | undefined,
  isOpen: (group: IGroup) => boolean,
): IFound[] | undefined {
  const words = wordsOf(query);
  const found = groups?.flatMap((group): IFound[] => {
    const where = `${group.on ?? group.parent?.name ?? ''} ${group.name}`;
    if (isHiddenWallet(group) && !isOpen(group)) {
      return isIn(words, where) ? [group] : [];
    }
    const own: IPerson[] = [];
    const rest: IPerson[] = [];
    group.people.forEach((person) => {
      const match = matchOf(words, person.name, where, [
        person.address,
        ...(addresses?.[person.key] ?? []),
      ]);
      if (!match) return;
      (match.own ? own : rest).push(
        match.found ? { ...person, found: match.found } : person,
      );
    });
    const people = [...own, ...rest];
    return people.length ? [{ ...group, people, hits: own.length }] : [];
  });
  // Accounts found by themselves first: Enter picks the first one, and a wallet's name brings along all that is in it.
  return found?.toSorted(
    (a, b) => Number(Boolean(b.hits)) - Number(Boolean(a.hits)),
  );
}
