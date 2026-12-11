import {
  cleanHeroName,
  cutHeroNameMiddle,
  glueHeroNameDashes,
  isBalancedHeroName,
} from './heroAmountFit';

const NO_BREAK_SPACE = '\u00A0';
const WORD_JOINER = '\u2060';

describe('cleanHeroName', () => {
  it('reads breaks and runs of spaces as one space', () => {
    expect(cleanHeroName('  Bored\n\tApe   #1 ')).toBe('Bored Ape #1');
  });

  it('drops characters that hide or reorder words', () => {
    expect(
      cleanHeroName('Safe\u202Egnp.exe\u202C\u200B Name\u2066\u2069\u00AD'),
    ).toBe('Safegnp.exe Name');
    expect(cleanHeroName('a\u0007b\u009Fc\uFEFFd')).toBe('abc d');
  });

  it('keeps joiners that emoji and scripts need', () => {
    expect(cleanHeroName('👨\u200D👩\u200D👧')).toBe('👨\u200D👩\u200D👧');
    expect(cleanHeroName('می\u200Cخواهم')).toBe('می\u200Cخواهم');
  });
});

describe('glueHeroNameDashes', () => {
  it('keeps a spaced dash with the part before it', () => {
    expect(glueHeroNameDashes('Uniswap - 0.01% - USDC/USDT')).toBe(
      `Uniswap${NO_BREAK_SPACE}- 0.01%${NO_BREAK_SPACE}- USDC/USDT`,
    );
  });

  it('leaves dashes inside words alone', () => {
    expect(glueHeroNameDashes('Lil-Pudgy #12')).toBe('Lil-Pudgy #12');
  });
});

describe('cutHeroNameMiddle', () => {
  const sentence =
    'You have been selected for an exclusive airdrop of 5,000 USDC before the window closes';

  it('keeps a name that already fits whole', () => {
    expect(cutHeroNameMiddle('Uniswap - 0.01% - USDC/USDT', 100)).toBe(
      glueHeroNameDashes('Uniswap - 0.01% - USDC/USDT'),
    );
  });

  it('cuts words between them, keeping the start and the end', () => {
    const cut = cutHeroNameMiddle(sentence, 40);
    expect(cut.startsWith('You have been')).toBe(true);
    expect(cut.endsWith('the window closes')).toBe(true);
    expect(cut).toContain(' … ');
    // Every word left is whole: no number is cut through.
    cut
      .replace(' … ', ' ')
      .split(' ')
      .forEach((word) => expect(sentence.split(' ')).toContain(word));
  });

  it('drops a dash left at either side of the ellipsis', () => {
    const cut = cutHeroNameMiddle(
      'Uniswap - 0.05% - WBTC/WETH - 13.0124<>15.4453 - Position - Range - Extra',
      30,
    );
    expect(cut).not.toMatch(/[-–—]\s*…|…\s*[-–—]/);
  });

  it('cuts an identifier anywhere, the ellipsis joined to both sides', () => {
    const id = 'LP_POSITION_0x7a250d5630b4cf539739df2c5dacb4c659f2488d';
    const cut = cutHeroNameMiddle(id, 20);
    expect(cut).toBe(
      `${id.slice(0, 10)}${WORD_JOINER}…${WORD_JOINER}${id.slice(-10)}`,
    );
  });

  it('never splits a character made of two code units', () => {
    const cut = cutHeroNameMiddle('🐸🐸🐸🐸🐸🐸🐸🐸', 3);
    expect(cut).toBe(`🐸🐸${WORD_JOINER}…${WORD_JOINER}🐸`);
  });
});

describe('isBalancedHeroName', () => {
  it('balances names of words only', () => {
    expect(isBalancedHeroName('Uniswap - 0.01% - USDC/USDT')).toBe(true);
    expect(isBalancedHeroName('CryptoPunk #7804')).toBe(false);
  });
});
