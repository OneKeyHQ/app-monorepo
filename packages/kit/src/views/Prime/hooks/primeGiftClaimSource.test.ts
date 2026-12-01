import {
  PRIME_GIFT_DISCOVERY_CHANNEL_LABELS,
  PRIME_GIFT_DISCOVERY_OPTION_SETS,
  getPrimeGiftDiscoveryOptions,
  resolvePrimeGiftDiscoveryOptionSet,
} from './primeGiftClaimSource';

describe('resolvePrimeGiftDiscoveryOptionSet', () => {
  it.each([
    ['zh-CN', 'zh-CN'],
    ['zh-HK', 'zh-HK'],
    ['zh-TW', 'zh-TW'],
    ['en', 'en'],
    ['en-US', 'en'],
    ['ja-JP', 'ja'],
    ['ko-KR', 'ko'],
    ['hi-IN', 'hi'],
    ['fr-FR', 'fr'],
    ['it-IT', 'it'],
    ['th-TH', 'th'],
    ['uk-UA', 'uk'],
    ['pt', 'pt'],
    ['pt-BR', 'pt-BR'],
    ['pt_BR', 'pt-BR'],
    ['de', 'de'],
    ['ru', 'ru'],
    ['vi', 'vi'],
    ['bn', 'bn'],
    ['id', 'id'],
    ['es', 'es'],
  ])('maps %s to %s', (locale, optionSet) => {
    expect(resolvePrimeGiftDiscoveryOptionSet(locale)).toBe(optionSet);
  });

  it('falls back to the English set for languages without their own set', () => {
    expect(resolvePrimeGiftDiscoveryOptionSet('nl-NL')).toBe('en');
    expect(resolvePrimeGiftDiscoveryOptionSet('zh')).toBe('en');
    expect(resolvePrimeGiftDiscoveryOptionSet(undefined)).toBe('en');
  });
});

describe('PRIME_GIFT_DISCOVERY_OPTION_SETS', () => {
  it('shows 10 to 12 unique options per language, other included', () => {
    for (const [optionSet, channels] of Object.entries(
      PRIME_GIFT_DISCOVERY_OPTION_SETS,
    )) {
      const total = channels.length + 1;
      expect({ optionSet, ok: total >= 10 && total <= 12 }).toEqual({
        optionSet,
        ok: true,
      });
      expect(new Set(channels).size).toBe(channels.length);
      for (const channel of channels) {
        expect(PRIME_GIFT_DISCOVERY_CHANNEL_LABELS[channel]).toBeTruthy();
      }
    }
  });

  it('covers every app language in the spec', () => {
    expect(Object.keys(PRIME_GIFT_DISCOVERY_OPTION_SETS).toSorted()).toEqual(
      [
        'bn',
        'de',
        'en',
        'es',
        'fr',
        'hi',
        'id',
        'it',
        'ja',
        'ko',
        'pt',
        'pt-BR',
        'ru',
        'th',
        'uk',
        'vi',
        'zh-CN',
        'zh-HK',
        'zh-TW',
      ].toSorted(),
    );
  });
});

describe('getPrimeGiftDiscoveryOptions', () => {
  it('shuffles the set and always pins other last', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i += 1) {
      const options = getPrimeGiftDiscoveryOptions('zh-CN');
      expect(options.at(-1)).toBe('other');
      expect(options.slice(0, -1).toSorted()).toEqual(
        [...PRIME_GIFT_DISCOVERY_OPTION_SETS['zh-CN']].toSorted(),
      );
      seen.add(options.join(','));
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('is deterministic for a given random source', () => {
    const random = () => 0;
    expect(getPrimeGiftDiscoveryOptions('en', random)).toEqual(
      getPrimeGiftDiscoveryOptions('en', random),
    );
  });
});
