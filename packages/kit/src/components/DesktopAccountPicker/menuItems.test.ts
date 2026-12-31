import { glyphOf, inWalletOrder, isDestructive, startsPart } from './menuItems';

import type { IEntry, IItemId } from './menuItems';

const entriesOf = (...ids: IItemId[]): IEntry[] =>
  ids.map((id) => ({ id, label: id }));
const partsOf = (entries: IEntry[], ofWallet: boolean) =>
  entries
    .filter((entry, index) => startsPart(entry, entries[index - 1], ofWallet))
    .map(({ id }) => id);

describe('a wallet’s menu', () => {
  it('has one order, whatever it was read in', () => {
    const entries = inWalletOrder(
      entriesOf('remove', 'addHidden', 'device', 'removeStandard', 'rename'),
    );
    expect(entries.map(({ id }) => id)).toEqual([
      'rename',
      'device',
      'addHidden',
      'removeStandard',
      'remove',
    ]);
    expect(partsOf(entries, true)).toEqual(['addHidden', 'removeStandard']);
  });

  it('has no line where a part is missing', () => {
    expect(partsOf(entriesOf('rename', 'hide', 'remove'), true)).toEqual([
      'remove',
    ]);
    expect(partsOf(entriesOf('manage', 'copyAll'), true)).toEqual([]);
  });

  it('keeps one it does not know, with what is in the wallet', () => {
    const entries = inWalletOrder(entriesOf('remove', 'other', 'rename'));
    expect(entries.map(({ id }) => id)).toEqual(['rename', 'other', 'remove']);
  });
});

describe('an account’s menu', () => {
  it('has a line only before taking it away', () => {
    expect(
      partsOf(
        entriesOf('copy', 'rename', 'privateKey', 'top', 'remove'),
        false,
      ),
    ).toEqual(['remove']);
  });
});

it('marks what takes something away, and lets an item have its own icon', () => {
  expect(entriesOf('removeStandard', 'hide').map(isDestructive)).toEqual([
    true,
    false,
  ]);
  expect(glyphOf({ id: 'backup', label: '', glyph: 'cloud' })).toBe('cloud');
  expect(glyphOf({ id: 'backup', label: '' })).toBe('backup');
});
