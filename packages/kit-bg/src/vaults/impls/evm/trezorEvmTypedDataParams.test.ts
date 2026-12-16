import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import { buildTrezorEvmTypedDataParams } from './trezorEvmTypedDataParams';

const typedData = {
  types: {
    EIP712Domain: [{ name: 'name', type: 'string' }],
    Mail: [{ name: 'contents', type: 'string' }],
  },
  primaryType: 'Mail',
  domain: { name: 'Ether Mail' },
  message: { contents: 'Hello' },
};

describe('buildTrezorEvmTypedDataParams', () => {
  it('builds parsed data and hashes for typed-data v4 hardware signing', () => {
    const params = buildTrezorEvmTypedDataParams({
      type: EMessageTypesEth.TYPED_DATA_V4,
      message: JSON.stringify(typedData),
    });

    expect(params.data).toEqual(typedData);
    expect(params.metamaskV4Compat).toBe(true);
    expect(params.domainSeparatorHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(params.messageHash).toMatch(/^[0-9a-f]{64}$/u);
  });

  it('marks typed-data v3 as non-v4 while keeping the same hash field names', () => {
    const params = buildTrezorEvmTypedDataParams({
      type: EMessageTypesEth.TYPED_DATA_V3,
      message: JSON.stringify(typedData),
    });

    expect(params.metamaskV4Compat).toBe(false);
    expect(params.domainSeparatorHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(params.messageHash).toMatch(/^[0-9a-f]{64}$/u);
  });

  it.each([EMessageTypesEth.TYPED_DATA_V3, EMessageTypesEth.TYPED_DATA_V4])(
    'hashes only the domain for domain-only %s',
    (type) => {
      const signParams = (message: Record<string, string>) =>
        buildTrezorEvmTypedDataParams({
          type,
          message: JSON.stringify({
            ...typedData,
            primaryType: 'EIP712Domain',
            message,
          }),
        });

      const params = signParams({
        name: 'Decoy domain',
        contents: 'ignored',
      });
      const empty = signParams({});
      expect(params.domainSeparatorHash).toMatch(/^[0-9a-f]{64}$/u);
      expect(empty.domainSeparatorHash).toBe(params.domainSeparatorHash);
      expect(params.messageHash).toBeUndefined();
      expect(empty.messageHash).toBeUndefined();
    },
  );
});
