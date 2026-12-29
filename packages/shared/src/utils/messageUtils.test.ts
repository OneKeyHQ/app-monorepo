/* eslint-disable @typescript-eslint/no-loop-func */
import { EMessageTypesEth } from '../../types/message';

import * as messageUtils from './messageUtils';

function getEip712SolidityTypes() {
  const types = ['bool', 'address', 'string', 'bytes'];
  const ints = Array.from(new Array(32)).map(
    (_, index) => `int${(index + 1) * 8}`,
  );
  const uints = Array.from(new Array(32)).map(
    (_, index) => `uint${(index + 1) * 8}`,
  );
  const bytes = Array.from(new Array(32)).map(
    (_, index) => `bytes${index + 1}`,
  );

  return [...types, ...ints, ...uints, ...bytes];
}

const eip712SolidityTypes = getEip712SolidityTypes();

describe('messageUtils', () => {
  describe('validateSignMessageData', () => {
    test('should throw if no from address', async () => {
      const message = '0x879a05';
      await expect(
        messageUtils.validateSignMessageData({
          type: EMessageTypesEth.PERSONAL_SIGN,
          message,
          payload: [message],
        } as any),
      ).rejects.toThrow(
        `Invalid "from" address: undefined must be a valid string.`,
      );
    });

    test('should throw if invalid from address', async () => {
      const from = '01';
      const message = '0x879a05';
      await expect(
        messageUtils.validateSignMessageData({
          type: EMessageTypesEth.PERSONAL_SIGN,
          message,
          payload: [message, from],
        } as any),
      ).rejects.toThrow(
        `Invalid "from" address: ${from} must be a valid string.`,
      );
    });

    test('should throw if invalid type from address', async () => {
      const from = 123;
      const message = '0x879a05';
      await expect(
        messageUtils.validateSignMessageData({
          type: EMessageTypesEth.PERSONAL_SIGN,
          message,
          payload: [message, from],
        } as any),
      ).rejects.toThrow(
        `Invalid "from" address: ${from} must be a valid string.`,
      );
    });

    test('should throw if no message', async () => {
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      await expect(
        messageUtils.validateSignMessageData({
          type: EMessageTypesEth.PERSONAL_SIGN,
          payload: [undefined, from],
        } as any),
      ).rejects.toThrow(`Invalid message: undefined must be a valid string.`);
    });

    test('should throw if invalid typed message', async () => {
      const message = 123;
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      await expect(
        messageUtils.validateSignMessageData({
          type: EMessageTypesEth.PERSONAL_SIGN,
          message,
          payload: [message, from],
        } as any),
      ).rejects.toThrow('Invalid message: 123 must be a valid string.');
    });

    test('should not throw if message is correct ', async () => {
      const message = 'test message';
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      await expect(
        messageUtils.validateSignMessageData({
          type: EMessageTypesEth.PERSONAL_SIGN,
          message,
          payload: [message, from],
        } as any),
      ).resolves.toBeUndefined();
    });
  });

  describe('validateTypedMessageDataV1', () => {
    test('should throw if no from address legacy', async () => {
      const message = [{}];
      await expect(
        messageUtils.validateTypedSignMessageDataV1({
          type: EMessageTypesEth.TYPED_DATA_V1,
          message,
        } as any),
      ).rejects.toThrow(
        `Invalid "from" address: undefined must be a valid string.`,
      );
    });

    test('should throw if invalid from address', async () => {
      const from = '3244e191f1b4903970224322180f1';
      const message = [{}];
      await expect(
        messageUtils.validateTypedSignMessageDataV1({
          type: EMessageTypesEth.TYPED_DATA_V1,
          message: [],
          payload: [message, from],
        } as any),
      ).rejects.toThrow(
        `Invalid "from" address: ${from} must be a valid string.`,
      );
    });

    test('should throw if invalid type from address', async () => {
      const from = 123;
      const message = [{}];
      await expect(
        messageUtils.validateTypedSignMessageDataV1({
          type: EMessageTypesEth.TYPED_DATA_V1,
          message: [],
          payload: [message, from],
        } as any),
      ).rejects.toThrow(
        `Invalid "from" address: ${from} must be a valid string.`,
      );
    });

    test('should throw if incorrect message', async () => {
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      const message = '0x879a05';
      await expect(
        messageUtils.validateTypedSignMessageDataV1({
          type: EMessageTypesEth.TYPED_DATA_V1,
          message,
          payload: [message, from],
        } as any),
      ).rejects.toThrow(`Invalid message: ${message} must be a valid array.`);
    });

    test('should throw if no message', async () => {
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      await expect(
        messageUtils.validateTypedSignMessageDataV1({
          type: EMessageTypesEth.TYPED_DATA_V1,
          payload: [undefined, from],
        } as any),
      ).rejects.toThrow('Invalid message: undefined must be a valid array.');
    });

    test('should throw if invalid type message', async () => {
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      const message = [{ name: 'test', type: 'string', value: 123 }];
      await expect(
        messageUtils.validateTypedSignMessageDataV1({
          type: EMessageTypesEth.TYPED_DATA_V1,
          message,
          payload: [message, from],
        } as any),
      ).rejects.toThrow('Expected EIP712 typed data.');
    });

    test('should not throw if message is correct', async () => {
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      const message = [{ name: 'test', type: 'string', value: 'test' }];
      await expect(
        messageUtils.validateTypedSignMessageDataV1({
          type: EMessageTypesEth.TYPED_DATA_V1,
          message,
          payload: [message, from],
        } as any),
      ).resolves.toBeUndefined();
    });
  });

  describe('validateTypedSignMessageDataV3V4', () => {
    const dataTyped =
      '{"types":{"EIP712Domain":[{"name":"name","type":"string"},{"name":"version","type":"string"},{"name":"chainId","type":"uint256"},{"name":"verifyingContract","type":"address"}],"Person":[{"name":"name","type":"string"},{"name":"wallet","type":"address"}],"Mail":[{"name":"from","type":"Person"},{"name":"to","type":"Person"},{"name":"contents","type":"string"}]},"primaryType":"Mail","domain":{"name":"Ether Mail","version":"1","chainId":1,"verifyingContract":"0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC"},"message":{"from":{"name":"Cow","wallet":"0xCD2a3d9F938E13CD947Ec05AbC7FE734Df8DD826"},"to":{"name":"Bob","wallet":"0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB"},"contents":"Hello, Bob!"}}';
    const mockedCurrentChainId = '1';
    test('should throw if no from address', async () => {
      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message: '0x879a05',
          } as any,
          mockedCurrentChainId,
        ),
      ).rejects.toThrow(
        `Invalid "from" address: undefined must be a valid string.`,
      );
    });

    test('should throw if invalid from address', async () => {
      const from = '3244e191f1b4903970224322180f1fb';
      const message = '0x879a05';
      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message,
            payload: [from, message],
          } as any,
          mockedCurrentChainId,
        ),
      ).rejects.toThrow(
        `Invalid "from" address: ${from} must be a valid string.`,
      );
    });

    test('should throw if invalid type from address', async () => {
      const from = 123;
      const message = '0x879a05';
      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message,
            payload: [from, message],
          } as any,
          mockedCurrentChainId,
        ),
      ).rejects.toThrow(
        `Invalid "from" address: ${from} must be a valid string.`,
      );
    });

    test('should throw if array message', async () => {
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      const message: [] = [];
      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message,
            payload: [from, message],
          } as any,
          mockedCurrentChainId,
        ),
      ).rejects.toThrow('Invalid message:');
    });

    test('should throw if no message', async () => {
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            payload: [from],
          } as any,
          mockedCurrentChainId,
        ),
      ).rejects.toThrow('Invalid message:');
    });

    test('should throw if no json valid message', async () => {
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      const message = 'uh oh';
      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message,
            payload: [from, message],
          } as any,
          mockedCurrentChainId,
        ),
      ).rejects.toThrow('Message data must be passed as a valid JSON string.');
    });

    test('should throw if current chain id is not present', async () => {
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message: dataTyped,
            payload: [from, dataTyped],
          } as any,
          undefined,
        ),
      ).rejects.toThrow('Current chainId cannot be null or undefined.');
    });

    test('should throw if current chain id is not convertible to integer', async () => {
      const unexpectedChainId = 'unexpected chain id';
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message: dataTyped.replace(`"chainId":1`, `"chainId":"0x1"`),
            payload: [
              from,
              dataTyped.replace(`"chainId":1`, `"chainId":"0x1"`),
            ],
          } as any,
          unexpectedChainId,
        ),
      ).rejects.toThrow(
        `Cannot sign messages for chainId "${mockedCurrentChainId}", because OneKey is switching networks.`,
      );
    });

    test('should throw if current chain id is not matched with provided in message message', async () => {
      const chainId = '2';
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message: dataTyped,
            payload: [from, dataTyped],
          } as any,
          chainId,
        ),
      ).rejects.toThrow(
        `Provided chainId "${mockedCurrentChainId}" must match the active chainId "${chainId}"`,
      );
    });

    // A DApp may name any chain id, and is refused before the user sees a page.
    // Reading a long one in hex takes seconds, and written out in full a short
    // one can fill megabytes.
    test.each([
      ['longer than a uint256 in hex', `0x${'f'.repeat(3000)}`],
      ['longer than a uint256 in decimal', '9'.repeat(3000)],
      ['short, with a huge exponent', '1e10000000'],
    ])('should refuse a chain id %s in few words', async (_what, chainId) => {
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      const message = dataTyped.replace(
        `"chainId":1`,
        `"chainId":"${chainId}"`,
      );
      const refusal: unknown = await messageUtils
        .validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message,
            payload: [from, message],
          } as any,
          mockedCurrentChainId,
        )
        .catch((e: unknown) => e);
      expect(refusal).toBeInstanceOf(Error);
      expect((refusal as Error).message.length).toBeLessThan(200);
    });

    test('should throw if message not in typed message schema', async () => {
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      const message = '{"greetings":"I am Alice"}';
      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message,
            payload: [from, message],
          } as any,
          mockedCurrentChainId,
        ),
      ).rejects.toThrow('Message Data must conform to EIP-712 schema.');
    });

    test('should not throw if message is correct', async () => {
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message: dataTyped,
            payload: [from, dataTyped],
          } as any,
          mockedCurrentChainId,
        ),
      ).resolves.toBeUndefined();
    });

    test('should not throw if message is correct (object format)', async () => {
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      const message = JSON.parse(dataTyped);
      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message,
            payload: [from, message],
          } as any,
          mockedCurrentChainId,
        ),
      ).resolves.toBeUndefined();
    });

    test('should match valid typed message', async () => {
      const typedMessage = {
        domain: {},
        message: {},
        primaryType: 'object',
        types: {
          EIP712Domain: [],
        },
      };

      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message: typedMessage,
            payload: [
              '0x3244e191f1b4903970224322180f1fbbc415696b',
              typedMessage,
            ],
          } as any,
          mockedCurrentChainId,
        ),
      ).resolves.toBeUndefined();
    });
    test('should allow custom types in addition to domain', async () => {
      const typedMessage = {
        domain: {},
        message: {},
        primaryType: 'Message',
        types: {
          EIP712Domain: [],
          Message: [],
        },
      };

      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message: typedMessage,
            payload: [
              '0x3244e191f1b4903970224322180f1fbbc415696b',
              typedMessage,
            ],
          } as any,
          mockedCurrentChainId,
        ),
      ).resolves.toBeUndefined();
    });

    eip712SolidityTypes.forEach((solidityType) => {
      test(`should allow custom type to have type of '${solidityType}'`, async () => {
        const typedMessage = {
          domain: {},
          message: {},
          primaryType: 'Message',
          types: {
            EIP712Domain: [],
            Message: [{ name: 'data', type: solidityType }],
          },
        };
        await expect(
          messageUtils.validateTypedSignMessageDataV3V4(
            {
              type: EMessageTypesEth.TYPED_DATA_V4,
              message: typedMessage,
              payload: [
                '0x3244e191f1b4903970224322180f1fbbc415696b',
                typedMessage,
              ],
            } as any,
            mockedCurrentChainId,
          ),
        ).resolves.toBeUndefined();
      });
    });

    test('should allow custom type to have a custom type', async () => {
      const typedMessage = {
        domain: {},
        message: {},
        primaryType: 'Message',
        types: {
          CustomValue: [{ name: 'value', type: 'string' }],
          EIP712Domain: [],
          Message: [{ name: 'data', type: 'CustomValue' }],
        },
      };

      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message: typedMessage,
            payload: [
              '0x3244e191f1b4903970224322180f1fbbc415696b',
              typedMessage,
            ],
          } as any,
          mockedCurrentChainId,
        ),
      ).resolves.toBeUndefined();
    });

    const invalidStrings = [undefined, null, 0, 1, [], {}];

    for (const invalidString of invalidStrings) {
      test(`should disallow a primary type with value '${String(
        invalidString,
      )}'`, async () => {
        const typedMessage = {
          domain: {},
          message: {},
          primaryType: invalidString,
          types: {
            EIP712Domain: [],
          },
        };

        await expect(
          messageUtils.validateTypedSignMessageDataV3V4(
            {
              type: EMessageTypesEth.TYPED_DATA_V4,
              message: typedMessage,
              payload: [
                '0x3244e191f1b4903970224322180f1fbbc415696b',
                typedMessage,
              ],
            } as any,
            mockedCurrentChainId,
          ),
        ).rejects.toThrow('Message Data must conform to EIP-712 schema.');
      });
    }

    const invalidObjects = [undefined, null, 0, 1, [], '', 'test'];
    for (const invalidObject of invalidObjects) {
      test(`should disallow a typed message with value ${JSON.stringify(invalidObject) ?? 'undefined'}`, async () => {
        await expect(
          messageUtils.validateTypedSignMessageDataV3V4(
            {
              type: EMessageTypesEth.TYPED_DATA_V4,
              message: invalidObject,
              payload: [
                '0x3244e191f1b4903970224322180f1fbbc415696b',
                invalidObject,
              ],
            } as any,
            mockedCurrentChainId,
          ),
        ).rejects.toThrow();
      });

      test(`should disallow a domain with value ${JSON.stringify(invalidObject) ?? 'undefined'}`, async () => {
        const typedMessage = {
          domain: invalidObject,
          message: {},
          primaryType: 'object',
          types: {
            EIP712Domain: [],
          },
        };

        await expect(
          messageUtils.validateTypedSignMessageDataV3V4(
            {
              type: EMessageTypesEth.TYPED_DATA_V4,
              message: typedMessage,
              payload: [
                '0x3244e191f1b4903970224322180f1fbbc415696b',
                typedMessage,
              ],
            } as any,
            mockedCurrentChainId,
          ),
        ).rejects.toThrow('Message Data must conform to EIP-712 schema.');
      });
      test(`should disallow a message with value ${JSON.stringify(invalidObject) ?? 'undefined'}`, async () => {
        const typedMessage = {
          domain: {},
          message: invalidObject,
          primaryType: 'object',
          types: {
            EIP712Domain: [],
          },
        };

        await expect(
          messageUtils.validateTypedSignMessageDataV3V4(
            {
              type: EMessageTypesEth.TYPED_DATA_V4,
              message: typedMessage,
              payload: [
                '0x3244e191f1b4903970224322180f1fbbc415696b',
                typedMessage,
              ],
            } as any,
            mockedCurrentChainId,
          ),
        ).rejects.toThrow('Message Data must conform to EIP-712 schema.');
      });

      test(`should disallow types with value ${JSON.stringify(invalidObject) ?? 'undefined'}`, async () => {
        const typedMessage = {
          domain: {},
          message: {},
          primaryType: 'object',
          types: invalidObject,
        };

        await expect(
          messageUtils.validateTypedSignMessageDataV3V4(
            {
              type: EMessageTypesEth.TYPED_DATA_V4,
              message: typedMessage,
              payload: [
                '0x3244e191f1b4903970224322180f1fbbc415696b',
                typedMessage,
              ],
            } as any,
            mockedCurrentChainId,
          ),
        ).rejects.toThrow('Message Data must conform to EIP-712 schema.');
      });
    }
    test('should require custom type properties to have a name', async () => {
      const typedMessage = {
        domain: {},
        message: {},
        primaryType: 'Message',
        types: {
          EIP712Domain: [],
          Message: [{ type: 'string' }],
        },
      };

      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message: typedMessage,
            payload: [
              '0x3244e191f1b4903970224322180f1fbbc415696b',
              typedMessage,
            ],
          } as any,
          mockedCurrentChainId,
        ),
      ).rejects.toThrow('Message Data must conform to EIP-712 schema.');
    });

    test('should require custom type properties to have a type', async () => {
      const typedMessage = {
        domain: {},
        message: {},
        primaryType: 'Message',
        types: {
          EIP712Domain: [],
          Message: [{ name: 'name' }],
        },
      };

      await expect(
        messageUtils.validateTypedSignMessageDataV3V4(
          {
            type: EMessageTypesEth.TYPED_DATA_V4,
            message: typedMessage,
            payload: [
              '0x3244e191f1b4903970224322180f1fbbc415696b',
              typedMessage,
            ],
          } as any,
          mockedCurrentChainId,
        ),
      ).rejects.toThrow('Message Data must conform to EIP-712 schema.');
    });

    const invalidTypes = [undefined, null, 0, 1, [], {}];

    for (const invalidType of invalidTypes) {
      it(`should disallow a type of '${String(invalidType)}'`, async () => {
        const typedMessage = {
          domain: {},
          message: {},
          primaryType: 'Message',
          types: {
            EIP712Domain: [],
            Message: [{ name: 'name', type: invalidType }],
          },
        };
        await expect(
          messageUtils.validateTypedSignMessageDataV3V4(
            {
              type: EMessageTypesEth.TYPED_DATA_V4,
              message: typedMessage,
              payload: [
                '0x3244e191f1b4903970224322180f1fbbc415696b',
                typedMessage,
              ],
            } as any,
            mockedCurrentChainId,
          ),
        ).rejects.toThrow('Message Data must conform to EIP-712 schema.');
      });
    }
  });

  describe('getValidUnsignedMessage', () => {
    const typedData =
      '{"types":{"EIP712Domain":[{"name":"name","type":"string"},{"name":"version","type":"string"},{"name":"chainId","type":"uint256"},{"name":"verifyingContract","type":"address"}],"Person":[{"name":"name","type":"string"},{"name":"wallet","type":"address"}],"Mail":[{"name":"from","type":"Person"},{"name":"to","type":"Person"},{"name":"contents","type":"string"}]},"primaryType":"Mail","domain":{"name":"Ether Mail","version":"1","chainId":1,"verifyingContract":"0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC"},"message":{"from":{"name":"Cow","wallet":"0xCD2a3d9F938E13CD947Ec05AbC7FE734Df8DD826"},"to":{"name":"Bob","wallet":"0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB"},"contents":"Hello, Bob!"}}';

    test('should return original data if no json valid message', () => {
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      const message = 'uh oh';
      const unsignedMessage = {
        type: EMessageTypesEth.TYPED_DATA_V4,
        message,
        payload: [from, message],
      };

      expect(messageUtils.getValidUnsignedMessage(unsignedMessage)).toBe(
        unsignedMessage,
      );
    });
    test('should return original data if message is correct', () => {
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      const message = typedData;
      const unsignedMessage = {
        type: EMessageTypesEth.TYPED_DATA_V4,
        message,
        payload: [from, message],
      };

      expect(messageUtils.getValidUnsignedMessage(unsignedMessage)).toBe(
        unsignedMessage,
      );
    });

    test('should return the sanitized message if fake message in the data', () => {
      const from = '0x3244e191f1b4903970224322180f1fbbc415696b';
      const data = JSON.parse(typedData);
      data.message[''] = {
        'target': 'THIS IS THE FAKE TARGET',
        'message': 'THIS IS A FAKE MESSAGE',
      };
      const unsignedMessage = {
        type: EMessageTypesEth.TYPED_DATA_V4,
        message: JSON.stringify(data),
        payload: [from, JSON.stringify(data)],
      };

      expect(messageUtils.getValidUnsignedMessage(unsignedMessage)).toBe(
        unsignedMessage,
      );
    });
  });
});
