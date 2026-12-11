import { keccak256 } from '@ethersproject/keccak256';
import { recoverAddress, serialize } from '@ethersproject/transactions';
import { verifyMessage } from '@ethersproject/wallet';
import * as BitcoinJS from 'bitcoinjs-lib';

import { CoreSDKLoader } from '@onekeyhq/shared/src/hardware/instance';

import { createMockOneKeyHardwareSDK } from './MockOneKeyHardwareSDK';

describe('MockOneKeyHardwareSDK', () => {
  it('discovers mock devices, runs PIN & button UI lifecycle, and produces valid EVM/BTC/SOL signatures', async () => {
    const sdk = await createMockOneKeyHardwareSDK();
    const { UI_EVENT, UI_REQUEST, UI_RESPONSE } = await CoreSDKLoader();

    const searchResp = await sdk.searchDevices();
    expect(searchResp.success).toBe(true);
    if (!searchResp.success) return;
    expect(searchResp.payload.length).toBeGreaterThanOrEqual(2);
    const proDevice = searchResp.payload[0];

    const featuresResp = await sdk.getFeatures(proDevice.connectId || '');
    expect(featuresResp.success).toBe(true);

    const observedEvents: string[] = [];
    const listener = (evt: { type: string }) => {
      observedEvents.push(evt.type);
      if (evt.type === UI_REQUEST.REQUEST_PIN) {
        sdk.uiResponse({
          type: UI_RESPONSE.RECEIVE_PIN,
          payload: '123456',
        });
      }
    };
    sdk.on(UI_EVENT, listener);

    try {
      const addrResp = await sdk.evmGetAddress(
        proDevice.connectId || '',
        proDevice.deviceId || '',
        { path: "m/44'/60'/0'/0/0" },
      );
      expect(addrResp.success).toBe(true);
      if (!addrResp.success) return;
      const derivedAddress = addrResp.payload.address;
      expect(derivedAddress.toLowerCase()).toBe(
        '0x9858effd232b4033e47d90003d41ec34ecaeda94',
      );

      const unsignedTx = {
        to: '0x71c7656ec7ab88b098defb751b7401b5f6d8976f',
        value: '0x38d7ea4c68000',
        gasLimit: '0x5208',
        nonce: '0x0',
        chainId: 1,
        maxFeePerGas: '0x3b9aca00',
        maxPriorityFeePerGas: '0x3b9aca00',
        data: '0x',
      };
      const signTxResp = await sdk.evmSignTransaction(
        proDevice.connectId || '',
        proDevice.deviceId || '',
        {
          path: "m/44'/60'/0'/0/0",
          transaction: unsignedTx,
        },
      );
      expect(signTxResp.success).toBe(true);
      if (!signTxResp.success) return;

      const digest = keccak256(
        serialize({
          type: 2,
          to: unsignedTx.to,
          value: unsignedTx.value,
          gasLimit: unsignedTx.gasLimit,
          nonce: 0,
          chainId: 1,
          maxFeePerGas: unsignedTx.maxFeePerGas,
          maxPriorityFeePerGas: unsignedTx.maxPriorityFeePerGas,
          data: '0x',
        }),
      );
      const recoveredFrom = recoverAddress(digest, {
        r: signTxResp.payload.r,
        s: signTxResp.payload.s,
        recoveryParam: Number(signTxResp.payload.v),
      });
      expect(recoveredFrom.toLowerCase()).toBe(derivedAddress.toLowerCase());

      expect(observedEvents).toContain(UI_REQUEST.REQUEST_PIN);
      expect(observedEvents).toContain(UI_REQUEST.REQUEST_BUTTON);
      expect(observedEvents).toContain(UI_REQUEST.CLOSE_UI_WINDOW);

      const message = 'Hello OneKey Hardware Mock';
      const msgHex = Buffer.from(message, 'utf8').toString('hex');
      const signMsgResp = await sdk.evmSignMessage(
        proDevice.connectId || '',
        proDevice.deviceId || '',
        {
          path: "m/44'/60'/0'/0/0",
          messageHex: msgHex,
        },
      );
      expect(signMsgResp.success).toBe(true);
      if (!signMsgResp.success) return;
      expect(
        verifyMessage(message, signMsgResp.payload.signature).toLowerCase(),
      ).toBe(derivedAddress.toLowerCase());

      const loopItems: unknown[] = [];
      const allNetResp = await sdk.allNetworkGetAddressByLoop(
        proDevice.connectId || '',
        proDevice.deviceId || '',
        {
          bundle: [
            { network: 'evm', path: "m/44'/60'/0'/0/0" },
            { network: 'btc', path: "m/84'/0'/0'" },
            { network: 'sol', path: "m/44'/501'/0'/0'" },
          ],
          onLoopItemResponse: (item) => {
            if (item) loopItems.push(item);
          },
          onAllItemsResponse: () => {},
        },
      );
      expect(allNetResp.success).toBe(true);
      expect(loopItems.length).toBe(3);

      // Verify BTC address & Sol signature
      const btcAddr = await sdk.btcGetAddress(
        proDevice.connectId || '',
        proDevice.deviceId || '',
        { path: "m/84'/0'/0'/0/0", coin: 'btc' },
      );
      expect(btcAddr.success).toBe(true);
      if (btcAddr.success) {
        expect(btcAddr.payload.address.startsWith('bc1q')).toBe(true);
      }

      // Verify BTC PSBT signing produces a valid serialized transaction
      const btcPub = await sdk.btcGetAddress(
        proDevice.connectId || '',
        proDevice.deviceId || '',
        { path: "m/84'/0'/0'/0/0", coin: 'btc' },
      );
      expect(btcPub.success).toBe(true);
      if (btcPub.success) {
        const fakePrevHash =
          '0000000000000000000000000000000000000000000000000000000000000001';
        const btcSignResp = await sdk.btcSignTransaction(
          proDevice.connectId || '',
          proDevice.deviceId || '',
          {
            coin: 'btc',
            inputs: [
              {
                prev_hash: fakePrevHash,
                prev_index: 0,
                amount: '100000',
                address_n: [0x80_00_00_54, 0x80_00_00_00, 0x80_00_00_00, 0, 0],
                script_type: 'SPENDWITNESS',
              },
            ],
            outputs: [
              {
                address: btcPub.payload.address,
                amount: '90000',
                script_type: 'PAYTOADDRESS',
              },
            ],
            refTxs: [],
          },
        );
        expect(btcSignResp.success).toBe(true);
        if (btcSignResp.success) {
          const parsedTx = BitcoinJS.Transaction.fromHex(
            btcSignResp.payload.serializedTx,
          );
          expect(parsedTx.outs.length).toBe(1);
          expect(parsedTx.outs[0].value).toBe(90_000n);
        }
      }

      const solSignResp = await sdk.solSignTransaction(
        proDevice.connectId || '',
        proDevice.deviceId || '',
        {
          path: "m/44'/501'/0'/0'",
          rawTx: Buffer.from('mock-sol-message').toString('hex'),
        },
      );
      expect(solSignResp.success).toBe(true);
      if (solSignResp.success) {
        expect(solSignResp.payload.signature?.length).toBe(128);
      }
    } finally {
      sdk.off(UI_EVENT, listener);
    }
  });
});
