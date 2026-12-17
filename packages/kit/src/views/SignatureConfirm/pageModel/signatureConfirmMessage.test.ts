import { prepareEvmSoftwareMessageForConfirmation } from '@onekeyhq/shared/src/utils/messageUtils';
import { buildTransactionSecurityJsonRpc } from '@onekeyhq/shared/src/utils/transactionSecurityUtils';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';
import {
  EMessageTypesAptos,
  EMessageTypesEth,
} from '@onekeyhq/shared/types/message';

import {
  getMessagePageReview,
  getMessagePageText,
  getMessageViewerText,
  getSignatureConfirmMessageContent,
} from './signatureConfirmMessage';

const OWNER = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const SPENDER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

const toHex = (text: string) =>
  `0x${Buffer.from(text, 'utf8').toString('hex')}`;

describe('local EVM confirmation', () => {
  const networkId = 'evm--12345';
  const signers = [
    { networkId, accountId: 'hd-1--0' },
    { networkId, accountId: 'imported--0' },
  ];
  const trezor = {
    networkId,
    accountId: 'hw-1--0',
    hardwareVendor: EHardwareVendor.trezor,
  };
  const keystone = { ...trezor, hardwareVendor: EHardwareVendor.keystone };
  const domain = {
    verifyingContract: OWNER,
    name: 'Unsigned name',
    extra: SPENDER,
  };
  const types = {
    EIP712Domain: [{ name: 'verifyingContract', type: 'address' }],
  };

  it.each([EMessageTypesEth.TYPED_DATA_V3, EMessageTypesEth.TYPED_DATA_V4])(
    'shows only declared domain fields in both layouts for %s',
    (type) => {
      for (const signer of [...signers, trezor, keystone]) {
        for (const message of [
          { verifyingContract: SPENDER, name: 'Decoy' },
          {},
        ]) {
          const data = { primaryType: 'EIP712Domain', types, domain, message };
          const unsigned = { type, message: JSON.stringify(data) };
          expect(getSignatureConfirmMessageContent(unsigned, signer)).toEqual({
            kind: 'typedData',
            title: 'EIP712Domain',
            app: undefined,
            fields: [{ label: 'VerifyingContract', value: OWNER }],
          });
          expect(JSON.parse(getMessageViewerText(unsigned, signer))).toEqual({
            verifyingContract: OWNER,
          });
          expect(JSON.parse(getMessagePageText(unsigned))).toEqual(data);
        }
      }
    },
  );

  it.each([{}, { EIP712Domain: [{ name: 'verifyingContract' }] }])(
    'shows the full request when the domain declaration cannot be read',
    (invalidTypes) => {
      const message = JSON.stringify({
        primaryType: 'EIP712Domain',
        types: invalidTypes,
        domain,
        message: { verifyingContract: SPENDER },
      });
      const unsigned = { type: EMessageTypesEth.TYPED_DATA_V4, message };
      for (const signer of [signers[0], trezor, keystone]) {
        expect(getSignatureConfirmMessageContent(unsigned, signer)).toEqual({
          kind: 'raw',
          raw: message,
        });
        expect(getMessageViewerText(unsigned, signer)).toBe(message);
      }
    },
  );

  describe.each([
    EMessageTypesEth.TYPED_DATA_V3,
    EMessageTypesEth.TYPED_DATA_V4,
  ])('domain confirmation with unknown signing scope for %s', (type) => {
    const data = {
      primaryType: 'EIP712Domain',
      types,
      domain,
      message: { verifyingContract: SPENDER },
    };
    const forwarded = JSON.stringify(data);
    it.each([
      { networkId, accountId: 'external--0' },
      { networkId, accountId: 'qr-1--0' },
      { networkId, accountId: 'hw-1--0' },
      { ...trezor, hardwareVendor: EHardwareVendor.ledger },
    ])('keeps both contracts under separate labels for %j', (signer) => {
      const unsigned = { type, message: forwarded };
      const expected = {
        domain: { verifyingContract: OWNER },
        message: { verifyingContract: SPENDER },
      };
      expect(JSON.parse(getMessageViewerText(unsigned, signer))).toEqual(
        expected,
      );
      expect(getSignatureConfirmMessageContent(unsigned, signer)).toMatchObject(
        {
          kind: 'typedData',
          fields: [
            {
              label: 'Domain',
              fields: [{ label: 'VerifyingContract', value: OWNER }],
            },
            {
              label: 'Message',
              fields: [{ label: 'VerifyingContract', value: SPENDER }],
            },
          ],
        },
      );
    });

    it('uses the forwarded contracts for external requests in either argument order', () => {
      const signer = { networkId, accountId: 'external--0' };
      for (const payload of [
        [OWNER, forwarded],
        [data, OWNER],
      ]) {
        const unsigned = { type, message: '{}', payload };
        expect(JSON.parse(getMessageViewerText(unsigned, signer))).toEqual({
          domain: { verifyingContract: OWNER },
          message: { verifyingContract: SPENDER },
        });
        expect(
          getSignatureConfirmMessageContent(unsigned, signer),
        ).toMatchObject({
          fields: [
            { label: 'Domain', fields: [{ value: OWNER }] },
            { label: 'Message', fields: [{ value: SPENDER }] },
          ],
        });
        expect(JSON.parse(getMessagePageText(unsigned, signer))).toEqual(data);
      }
    });

    it('keeps non-EVM display unchanged', () => {
      const unsigned = { type, message: forwarded };
      const signer = { ...trezor, networkId: 'btc--0' };
      expect(getSignatureConfirmMessageContent(unsigned, signer)).toEqual(
        getSignatureConfirmMessageContent(unsigned),
      );
      expect(JSON.parse(getMessageViewerText(unsigned, signer))).toEqual(
        data.message,
      );
    });
  });

  it.each(['hd-1--0', 'hw-1--0'])(
    'uses the cleaned Conflux V4 amount for %s in summary and full review',
    (accountId) => {
      const signer = { networkId: 'cfx--1029', accountId };
      const message =
        '{"primaryType":"Transfer","types":{"CIP23Domain":[],"Transfer":[{"name":"amount","type":"uint256"}]},"domain":{},"message":{"amount":"5","amount":"7","extra":9007199254740993}}';
      const unsigned = { type: EMessageTypesEth.TYPED_DATA_V4, message };
      const full = getMessagePageText(unsigned, signer);
      expect(JSON.parse(full)).toEqual({
        ...(JSON.parse(message) as object),
        message: { amount: '7' },
      });
      expect(full).not.toContain('"5"');
      expect(full).not.toContain('extra');
      expect(JSON.parse(getMessageViewerText(unsigned, signer))).toEqual({
        amount: '7',
      });
      expect(getSignatureConfirmMessageContent(unsigned, signer)).toMatchObject(
        { fields: [{ label: 'Amount', value: '7' }] },
      );
      expect(unsigned.message).toBe(message);
    },
  );

  it.each([EMessageTypesEth.TYPED_DATA_V3, EMessageTypesEth.TYPED_DATA_V4])(
    'shows both signed structures for OneKey %s without undeclared fields',
    (type) => {
      const signer = { ...trezor, hardwareVendor: EHardwareVendor.onekey };
      const data = {
        primaryType: 'EIP712Domain',
        types,
        domain,
        message: { verifyingContract: SPENDER, extra: OWNER },
      };
      for (const message of [JSON.stringify(data), data] as const) {
        const unsigned = { type, message: message as string };
        expect(JSON.parse(getMessageViewerText(unsigned, signer))).toEqual({
          domain: { verifyingContract: OWNER },
          message: { verifyingContract: SPENDER },
        });
        expect(
          getSignatureConfirmMessageContent(unsigned, signer),
        ).toMatchObject({
          kind: 'typedData',
          fields: [
            {
              label: 'Domain',
              fields: [{ label: 'VerifyingContract', value: OWNER }],
            },
            {
              label: 'Message',
              fields: [{ label: 'VerifyingContract', value: SPENDER }],
            },
          ],
        });
      }
    },
  );

  it('preserves the verbatim Keystone request when cleanup fails on a nested null and a domain integer is unsafe', () => {
    const message =
      '{"primaryType":"EIP712Domain","types":{"EIP712Domain":[{"name":"value","type":"uint256"},{"name":"proof","type":"Proof"}],"Proof":[]},"domain":{"value":9007199254740993,"proof":{}},"message":{"proof":null}}';
    const unsigned = { type: EMessageTypesEth.TYPED_DATA_V4, message };
    expect(getSignatureConfirmMessageContent(unsigned, keystone)).toEqual({
      kind: 'raw',
      raw: message,
    });
    expect(getMessageViewerText(unsigned, keystone)).toBe(message);
    expect(getMessagePageText(unsigned)).toBe(message);
  });

  it.each([EMessageTypesEth.TYPED_DATA_V3, EMessageTypesEth.TYPED_DATA_V4])(
    'reviews the %s RPC argument unchanged for external accounts in either parameter order',
    (type) => {
      const signer = { networkId, accountId: 'external--0' };
      const forwarded =
        '{"types":{"EIP712Domain":[],"Claim":[{"name":"amount","type":"uint256"}]},"primaryType":"Claim","domain":{},"message":{"amount":9007199254740993}}';
      for (const payload of [
        [OWNER, forwarded],
        [forwarded, OWNER],
      ]) {
        const unsigned = {
          type,
          message: forwarded.replace('993', '992'),
          payload,
        };
        expect(getMessagePageText(unsigned, signer)).toBe(forwarded);
        expect(getMessageViewerText(unsigned, signer)).toBe(forwarded);
        expect(getSignatureConfirmMessageContent(unsigned, signer)).toEqual({
          kind: 'raw',
          raw: forwarded,
        });
        expect(unsigned.message).toContain('9007199254740992');
      }
    },
  );

  it('uses the forwarded external object for summary and full message', () => {
    const signer = { networkId, accountId: 'external--0' };
    const forwarded = {
      primaryType: 'Claim',
      message: { amount: '9007199254740993' },
    };
    const unsigned = {
      type: EMessageTypesEth.TYPED_DATA_V4,
      message: '{}',
      payload: [OWNER, forwarded],
    };
    expect(JSON.parse(getMessagePageText(unsigned, signer))).toEqual(forwarded);
    expect(JSON.parse(getMessageViewerText(unsigned, signer))).toEqual(
      forwarded.message,
    );
    expect(getSignatureConfirmMessageContent(unsigned, signer)).toMatchObject({
      fields: [{ label: 'Amount', value: '9007199254740993' }],
    });
  });

  it('keeps an unsafe signed amount verbatim in both Keystone layouts on cleanup failure', () => {
    const message =
      '{"primaryType":"Claim","types":{"EIP712Domain":[],"Claim":[{"name":"amount","type":"uint256"},{"name":"proof","type":"Proof"}],"Proof":[]},"domain":{},"message":{"amount":9007199254740993,"proof":null}}';
    const unsigned = { type: EMessageTypesEth.TYPED_DATA_V4, message };
    expect(getSignatureConfirmMessageContent(unsigned, keystone)).toEqual({
      kind: 'raw',
      raw: message,
    });
    expect(getMessageViewerText(unsigned, keystone)).toBe(message);
    expect(getMessagePageText(unsigned, keystone)).toBe(message);
  });

  it('normalizes only JSON-parsed signer inputs when cleanup retains the original string', () => {
    const message =
      '{"primaryType":"Claim","types":{"EIP712Domain":[],"Claim":[{"name":"amount","type":"uint256"},{"name":"proof","type":"Proof"},{"name":"fee","type":"uint256"}],"Proof":[]},"domain":{},"message":{"amount":9007199254740993,"proof":null,"fee":1.00000000000000001}}';
    const unsigned = {
      type: EMessageTypesEth.TYPED_DATA_V4,
      message,
      payload: [OWNER, message],
    };
    const parsed = message
      .replace('993', '992')
      .replace('1.00000000000000001', '1');
    for (const signer of [
      ...signers,
      trezor,
      { ...trezor, hardwareVendor: EHardwareVendor.onekey },
    ]) {
      expect(getMessagePageText(unsigned, signer)).toBe(parsed);
      expect(JSON.parse(getMessageViewerText(unsigned, signer))).toMatchObject({
        amount: 9_007_199_254_740_992,
        fee: 1,
      });
    }
    for (const signer of [
      keystone,
      { networkId, accountId: 'external--0' },
      { networkId, accountId: 'qr-1--0' },
    ]) {
      expect(getMessagePageText(unsigned, signer)).toBe(message);
      expect(getMessageViewerText(unsigned, signer)).toBe(message);
    }
    expect(unsigned.message).toBe(message);
  });

  it('renders object input as text even if cleanup fails on a nullable struct', () => {
    const data = {
      primaryType: 'Claim',
      types: {
        EIP712Domain: [],
        Claim: [{ name: 'proof', type: 'Proof' }],
        Proof: [],
      },
      domain: {},
      message: { proof: null },
    };
    const unsigned = {
      type: EMessageTypesEth.TYPED_DATA_V4,
      message: data as unknown as string,
    };
    for (const signer of [keystone, ...signers]) {
      expect(JSON.parse(getMessageViewerText(unsigned, signer))).toEqual(
        data.message,
      );
      expect(JSON.parse(getMessagePageText(unsigned, signer))).toEqual(data);
    }
  });

  it.each(['hd-1--0', 'hw-1--0'])(
    'projects Conflux amounts after non-finite undeclared data prevents cleanup for %s',
    (accountId) => {
      const signer = { networkId: 'cfx--1029', accountId };
      const message =
        '{"primaryType":"Transfer","types":{"CIP23Domain":[{"name":"name","type":"string"}],"Transfer":[{"name":"amount","type":"uint256"}]},"domain":{"name":"DApp","unused":1e400},"message":{"amount":"5","amount":"7","extra":"ignore"}}';
      const unsigned = { type: EMessageTypesEth.TYPED_DATA_V4, message };
      const full = getMessagePageText(unsigned, signer);
      expect(full).not.toContain('"5"');
      expect(full).not.toContain('unused');
      expect(full).not.toContain('extra');
      expect(JSON.parse(full)).toMatchObject({
        domain: { name: 'DApp' },
        message: { amount: '7' },
      });
      expect(JSON.parse(getMessageViewerText(unsigned, signer))).toEqual({
        amount: '7',
      });
      expect(unsigned.message).toBe(message);
    },
  );

  it.each(['cfx--1029', 'evm--1'])(
    'reviews only the parsed amount when a type carries overflow metadata on %s',
    (chain) => {
      const message =
        '{"types":{"EIP712Domain":[],"Transfer":[{"name":"amount","type":"uint256","metadata":1e400}]},"primaryType":"Transfer","domain":{},"message":{"amount":"5","amount":"7"}}';
      const request = { type: EMessageTypesEth.TYPED_DATA_V4, message };
      const signer = {
        networkId: chain,
        accountId: chain.startsWith('cfx') ? 'hw-1--0' : 'hd-1--0',
      };
      const review = getMessagePageReview(request, signer);
      expect(review.text).not.toContain('"5"');
      expect(JSON.parse(review.text)).toEqual({
        types: {
          EIP712Domain: [],
          Transfer: [{ name: 'amount', type: 'uint256' }],
        },
        primaryType: 'Transfer',
        domain: {},
        message: { amount: '7' },
      });
      expect(JSON.parse(getMessageViewerText(request, signer))).toEqual({
        amount: '7',
      });
      expect(request.message).toBe(message);
    },
  );

  it('does not use a supplied Conflux declaration for an EVM domain', () => {
    const message =
      '{"primaryType":"Claim","types":{"EIP712Domain":[{"name":"name","type":"string"}],"CIP23Domain":[{"name":"other","type":"string"}],"Claim":[]},"domain":{"name":"EVM","other":"Decoy","unused":1e400},"message":{}}';
    const full = getMessagePageText(
      { type: EMessageTypesEth.TYPED_DATA_V4, message },
      signers[0],
    );
    expect(JSON.parse(full)).toMatchObject({ domain: { name: 'EVM' } });
    expect(full).not.toContain('Decoy');
  });

  it('offers the original only for different signing inputs, before display formatting', () => {
    const signer = { networkId, accountId: 'external--0' };
    const message = '{"message":{"amount":"5"}}';
    const unsigned = {
      type: EMessageTypesEth.TYPED_DATA_V4,
      message,
      payload: [OWNER, message],
    };
    const unchanged = getMessagePageReview(unsigned, signer);
    expect(unchanged.text).toContain('\n');
    expect(unchanged.original).toBeUndefined();
    const original = ' {"message":{"amount":"3"}} ';
    expect(
      getMessagePageReview(unsigned, signer, {
        ...unsigned,
        message: original,
      }),
    ).toEqual({ ...unchanged, original });
  });

  it.each(signers)(
    'shows and scans the prepared alias for $accountId',
    (signer) => {
      const data = {
        primaryType: 'Claim',
        types: {
          EIP712Domain: [],
          Claim: [
            { name: 'value', type: 'uint256' },
            { name: 'proof', type: 'Proof' },
          ],
          Proof: [],
        },
        domain: {},
        message: { value1: '9007199254740993', proof: null },
      };
      const message = JSON.stringify(data);
      const unsigned = {
        type: EMessageTypesEth.TYPED_DATA_V4,
        message,
        payload: [OWNER, message],
      };
      const effective = prepareEvmSoftwareMessageForConfirmation({
        ...signer,
        unsignedMessage: unsigned,
      });
      expect(getMessagePageReview(effective, signer, unsigned).original).toBe(
        message,
      );
      expect(
        getSignatureConfirmMessageContent(effective, signer),
      ).toMatchObject({
        fields: [
          { label: 'Value', value: '9007199254740993' },
          { label: 'Proof', fields: [] },
        ],
      });
      expect(JSON.parse(getMessageViewerText(effective, signer))).toMatchObject(
        {
          value: '9007199254740993',
        },
      );
      expect(
        buildTransactionSecurityJsonRpc({
          jsonRpcRequest: {
            method: 'eth_signTypedData_v4',
            params: unsigned.payload,
          },
          unsignedMessage: effective,
        }),
      ).toEqual({
        method: 'eth_signTypedData_v4',
        params: [OWNER, effective.message],
      });
    },
  );
});

describe('getSignatureConfirmMessageContent', () => {
  it('reads a personal_sign message sent as hex as its text', () => {
    const text = 'Sign in to app.example.org\n\nNonce: 8f2c41d9';
    expect(
      getSignatureConfirmMessageContent({
        type: EMessageTypesEth.PERSONAL_SIGN,
        message: toHex(text),
      }),
    ).toEqual({ kind: 'text', text });
  });

  it('keeps bytes that are not text as sent', () => {
    expect(
      getSignatureConfirmMessageContent({
        type: EMessageTypesEth.PERSONAL_SIGN,
        message: '0x01',
      }),
    ).toEqual({ kind: 'raw', raw: '0x01' });
    expect(
      getSignatureConfirmMessageContent({
        type: EMessageTypesEth.PERSONAL_SIGN,
        message: '0xff',
      }),
    ).toEqual({ kind: 'raw', raw: '0xff' });
  });

  it('never reads an eth_sign hash as text', () => {
    const hash = `0x${'9a3f5c1e'.repeat(8)}`;
    expect(
      getSignatureConfirmMessageContent({
        type: EMessageTypesEth.ETH_SIGN,
        message: hash,
      }),
    ).toEqual({ kind: 'raw', raw: hash });
  });

  it('lists typed data field by field under its type and app', () => {
    const message = JSON.stringify({
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'chainId', type: 'uint256' },
        ],
      },
      primaryType: 'Order',
      domain: { name: 'Example Exchange', chainId: 1 },
      message: {
        maker: OWNER,
        details: { spender: SPENDER, amount: '1000', partial: false },
        fees: [10, 20],
      },
    });
    expect(
      getSignatureConfirmMessageContent({
        type: EMessageTypesEth.TYPED_DATA_V4,
        message,
      }),
    ).toEqual({
      kind: 'typedData',
      title: 'Order',
      app: 'Example Exchange',
      fields: [
        { label: 'Maker', value: OWNER },
        {
          label: 'Details',
          fields: [
            { label: 'Spender', value: SPENDER },
            { label: 'Amount', value: '1000' },
            { label: 'Partial', value: 'false' },
          ],
        },
        {
          label: 'Fees',
          fields: [
            { label: '#1', value: '10' },
            { label: '#2', value: '20' },
          ],
        },
      ],
    });
  });

  it('lists only the fields its types sign, and keeps apart names that would read alike', () => {
    const message = JSON.stringify({
      types: {
        EIP712Domain: [{ name: 'name', type: 'string' }],
        Mail: [
          { name: 'recipient', type: 'address' },
          { name: 'amount', type: 'uint256' },
          { name: 'items', type: 'Item[]' },
        ],
        Item: [
          { name: 'note', type: 'string' },
          { name: 'Note', type: 'string' },
        ],
      },
      primaryType: 'Mail',
      domain: { name: 'Example' },
      message: {
        // Not in its type, so not signed: a site can write anything here.
        Recipient: OWNER,
        recipient: SPENDER,
        amount: '5',
        items: [{ note: 'a', Note: 'b' }],
        extra: 'unsigned',
      },
    });
    expect(
      getSignatureConfirmMessageContent({
        type: EMessageTypesEth.TYPED_DATA_V4,
        message,
      }),
    ).toEqual({
      kind: 'typedData',
      title: 'Mail',
      app: 'Example',
      fields: [
        { label: 'Recipient', value: SPENDER },
        { label: 'Amount', value: '5' },
        {
          label: 'Items',
          fields: [
            {
              label: '#1',
              fields: [
                { label: 'note', value: 'a' },
                { label: 'Note', value: 'b' },
              ],
            },
          ],
        },
      ],
    });
  });

  it('lists v1 typed data by name', () => {
    expect(
      getSignatureConfirmMessageContent({
        type: EMessageTypesEth.TYPED_DATA_V1,
        message: JSON.stringify([
          { type: 'string', name: 'note', value: 'Hello' },
          { type: 'uint32', name: 'count', value: '7' },
        ]),
      }),
    ).toEqual({
      kind: 'typedData',
      fields: [
        { label: 'Note', value: 'Hello' },
        { label: 'Count', value: '7' },
      ],
    });
  });

  it('shows typed data that does not parse as its text', () => {
    expect(
      getSignatureConfirmMessageContent({
        type: EMessageTypesEth.TYPED_DATA_V4,
        message: '{not json',
      }),
    ).toEqual({ kind: 'text', text: '{not json' });
  });
  it('names no app the domain doesn’t sign', () => {
    const typedData = (domainTypes: { name: string; type: string }[]) =>
      JSON.stringify({
        types: {
          EIP712Domain: domainTypes,
          Mail: [{ name: 'note', type: 'string' }],
        },
        primaryType: 'Mail',
        domain: { name: 'Uniswap', chainId: 1 },
        message: { note: 'hi' },
      });
    const appOf = (message: string) => {
      const content = getSignatureConfirmMessageContent({
        type: EMessageTypesEth.TYPED_DATA_V4,
        message,
      });
      return content.kind === 'typedData' ? content.app : 'not typed data';
    };
    // Left out of EIP712Domain, the name isn't hashed: a site could write any app's name there.
    expect(appOf(typedData([{ name: 'chainId', type: 'uint256' }]))).toBe(
      undefined,
    );
    expect(
      appOf(
        typedData([
          { name: 'name', type: 'string' },
          { name: 'chainId', type: 'uint256' },
        ]),
      ),
    ).toBe('Uniswap');
  });
});

describe('getMessagePageText', () => {
  it('lays out typed data whole, domain included', () => {
    const typedData = {
      types: { Permit: [{ name: 'owner', type: 'address' }] },
      primaryType: 'Permit',
      domain: { name: 'USD Coin', chainId: 1 },
      message: { owner: '0x00000000000000000000000000000000000000aa' },
    };
    const text = getMessagePageText({
      type: EMessageTypesEth.TYPED_DATA_V4,
      message: JSON.stringify(typedData),
    });
    expect(text).toBe(JSON.stringify(typedData, null, 2));
    expect(text).toContain('"domain"');
  });

  it.each([EMessageTypesEth.TYPED_DATA_V3, EMessageTypesEth.TYPED_DATA_V4])(
    'shows the cleaned %s amount in full text without mutating the request',
    (type) => {
      const message =
        '{"types":{"EIP712Domain":[],"Claim":[{"name":"amount","type":"uint256"}]},"primaryType":"Claim","domain":{},"message":{"amount":9007199254740993}}';
      const unsigned = { type, message };
      const text = getMessagePageText(unsigned);
      expect(text).toContain('9007199254740992');
      expect(text).not.toContain('9007199254740993');
      expect(unsigned.message).toBe(message);
    },
  );

  it('keeps typed data that does not parse as sent', () => {
    expect(
      getMessagePageText({
        type: EMessageTypesEth.TYPED_DATA_V4,
        message: 'not json',
      }),
    ).toBe('not json');
  });

  it('reads a personal_sign message sent as hex as its text', () => {
    expect(
      getMessagePageText({
        type: EMessageTypesEth.PERSONAL_SIGN,
        message: '0x68656c6c6f',
      }),
    ).toBe('hello');
  });

  it('shows the full text an Aptos signature covers, not only the site’s part', () => {
    const fullMessage =
      'APTOS\naddress: 0x1\napplication: app.example.org\nchainId: 1\nmessage: Sign in\nnonce: 42';
    const unsignedMessage = {
      type: EMessageTypesAptos.SIGN_MESSAGE,
      message: fullMessage,
      payload: {
        address: '0x1',
        application: 'app.example.org',
        chainId: 1,
        message: 'Sign in',
        nonce: '42',
        fullMessage,
      },
    };
    expect(getMessagePageText(unsignedMessage)).toBe(fullMessage);
    // The page's body keeps the site's words.
    expect(getSignatureConfirmMessageContent(unsignedMessage)).toEqual({
      kind: 'text',
      text: 'Sign in',
    });
  });
});
