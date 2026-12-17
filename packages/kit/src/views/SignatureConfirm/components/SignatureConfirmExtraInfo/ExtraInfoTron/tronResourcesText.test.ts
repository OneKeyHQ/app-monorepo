import { formatTronResources } from './tronResourcesText';

// The words as a language writes them, with the numbers put in.
function intlFor(message: string) {
  return {
    formatMessage: (
      _descriptor: unknown,
      values?: Record<string, string | number>,
    ) =>
      message.replace(/\{(\w+)\}/g, (_match, key: string) =>
        String(values?.[key] ?? ''),
      ),
  } as Parameters<typeof formatTronResources>[0];
}

describe('formatTronResources', () => {
  const english = intlFor('{num_1} Energy + {num_2} Bandwidth');

  it('says both when the transaction takes energy', () => {
    expect(
      formatTronResources(english, { energy: 13_962, bandwidth: 345 }),
    ).toBe('13962 Energy + 345 Bandwidth');
  });

  it('says only the bandwidth when it takes none, whether the energy comes as a number or text', () => {
    expect(formatTronResources(english, { energy: 0, bandwidth: 266 })).toBe(
      '266 Bandwidth',
    );
    expect(
      formatTronResources(english, { energy: '0', bandwidth: '266' }),
    ).toBe('266 Bandwidth');
  });

  it("keeps a language's own order for the bandwidth half", () => {
    expect(
      formatTronResources(intlFor('Energy: {num_1} + Bandwidth: {num_2}'), {
        energy: 0,
        bandwidth: 266,
      }),
    ).toBe('Bandwidth: 266');
  });

  it('says both when the words have no single plus to split them at', () => {
    expect(
      formatTronResources(intlFor('{num_1} Energy, {num_2} Bandwidth'), {
        energy: 0,
        bandwidth: 266,
      }),
    ).toBe('0 Energy, 266 Bandwidth');
  });
});
