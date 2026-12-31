import { addressBitsOf, bitsOf, matchOf, searchIn, wordsOf } from './search';

import type { IGroup, IPerson } from './types';

const ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';
const personOf = (name: string, address = '') =>
  ({ key: name, name, address }) as IPerson;
const groupOf = (id: string, name: string, people: IPerson[], hidden = false) =>
  ({
    id,
    name,
    people,
    wallet: {
      id: hidden ? `hw-${id}` : `hd-${id}`,
      type: hidden ? 'hw' : 'hd',
      passphraseState: hidden ? 'state' : undefined,
    },
  }) as unknown as IGroup;
const textOf = (bits: { text: string }[]) =>
  bits.map(({ text }) => text).join('');
const hitOf = (bits: { text: string; hit: boolean }[]) =>
  bits.filter(({ hit }) => hit).map(({ text }) => text);

describe('matchOf', () => {
  it('takes the words in any order, from the account and its wallet', () => {
    const words = wordsOf('  13 Wallet 1 ');
    expect(matchOf(words, 'Account #13', 'Wallet 1', [])).toEqual({
      own: true,
    });
    expect(matchOf(words, 'Account #2', 'Wallet 1', [])).toBeUndefined();
  });

  it('says when an account is only there for its wallet', () => {
    expect(matchOf(['savings'], 'Account #1', 'Savings', [])).toEqual({
      own: false,
    });
  });

  it('says by which address it was found', () => {
    expect(matchOf(['90ab'], 'Main', 'Wallet 1', [undefined, ADDRESS])).toEqual(
      { own: true, found: ADDRESS },
    );
  });

  it('does not look for a short word beside another in the addresses', () => {
    expect(matchOf(['main', '12'], 'Main', 'Wallet', [ADDRESS])).toBe(
      undefined,
    );
    expect(matchOf(['12'], 'Main', 'Wallet', [ADDRESS])?.found).toBe(ADDRESS);
  });
});

describe('searchIn', () => {
  const own = groupOf('1', 'Trading', [personOf('Main'), personOf('Savings')]);
  const other = groupOf('2', 'Savings', [personOf('One')]);
  const hidden = groupOf('3', 'Holidays', [personOf('Secret')], true);

  it('puts accounts found by themselves before those of a wallet', () => {
    const found = searchIn([other, own], 'savings', undefined, () => true);
    expect(found?.map(({ id, hits }) => [id, hits])).toEqual([
      ['1', 1],
      ['2', 0],
    ]);
  });

  it('never says what is in a hidden wallet that is closed', () => {
    const closed = () => false;
    expect(searchIn([hidden], 'secret', undefined, closed)).toEqual([]);
    expect(searchIn([hidden], 'holi', undefined, closed)).toEqual([hidden]);
    expect(
      searchIn([hidden], 'secret', undefined, () => true)?.[0].people,
    ).toHaveLength(1);
  });

  it('looks in the addresses it is given for the account', () => {
    const found = searchIn([own], '90abc', { Main: [ADDRESS] }, () => true);
    expect(found?.[0].people).toEqual([
      expect.objectContaining({ key: 'Main', found: ADDRESS }),
    ]);
  });
});

describe('what is shown of it', () => {
  it('marks every word and keeps the text whole', () => {
    const bits = bitsOf('Account #13', ['13', 'acc']);
    expect(textOf(bits)).toBe('Account #13');
    expect(hitOf(bits)).toEqual(['Acc', '13']);
  });

  it('shortens an address as everywhere', () => {
    expect(textOf(addressBitsOf(ADDRESS, []))).toBe('0x1234...5678');
  });

  it('shows what was typed where it is in the address', () => {
    const middle = addressBitsOf(ADDRESS, ['90abcd']);
    expect(hitOf(middle)).toEqual(['90abcd']);
    expect(textOf(middle)).toMatch(/^0x1234\.\.\..*90abcd.*\.\.\.5678$/);
    expect(hitOf(addressBitsOf(ADDRESS, ['0x12345678']))).toEqual([
      '0x12345678',
    ]);
    expect(hitOf(addressBitsOf(ADDRESS, ['345678'])).join('')).toContain(
      '3456',
    );
  });
});
