import fs from 'fs';
import os from 'os';
import path from 'path';

import { createXmrNativeRuntimeApi } from '@onekeyhq/core/src/chains/xmr/sdkXmrRuntime/carrier/nativeRuntime';
import { readXmrRuntimeError } from '@onekeyhq/core/src/chains/xmr/sdkXmrRuntime/runtimeError';
import zcashImpl from '@onekeyhq/core/src/chains/zcash/sdkZcash/impl';
import { readZcashRuntimeError } from '@onekeyhq/core/src/chains/zcash/sdkZcash/runtimeError';

import {
  buildNativeRuntimeError,
  decodePrivacyChainResult,
  registerPrivacyChainNativeBridge,
  resetPrivacyChainNativeBridge,
  setPrivacyChainNativeVisibility,
  splitPrivacyChainArgs,
} from './privacyChainNativeBridge';
import { isWasmRuntimeError } from './privacyChainWorkerClient';

import type { IPrivacyChainNativeBridge } from './privacyChainNativeBridge';

const LOCAL_DESKTOP_ADDON_INDEX = path.resolve(
  __dirname,
  '../../../../../app-modules/desktop/shared/electron-privacy-chain/index.cjs',
);

const hasLocalDesktopAddon = fs.existsSync(LOCAL_DESKTOP_ADDON_INDEX);

describe('privacyChainNativeBridge', () => {
  afterEach(() => {
    resetPrivacyChainNativeBridge();
  });

  it('splits binary Uint8Array inputs, bigints, and undefined values cleanly', () => {
    const sk = new Uint8Array([1, 2, 3]);
    const pczt = new Uint8Array([4, 5]);
    const { argsJson, binaryInputs } = splitPrivacyChainArgs([
      'main',
      sk,
      1_234_567_890_123_456_789n,
      undefined,
      pczt,
      'review',
    ]);

    expect(JSON.parse(argsJson)).toEqual([
      'main',
      '1234567890123456789',
      null,
      'review',
    ]);
    expect(binaryInputs).toHaveLength(2);
    expect(Array.from(binaryInputs[0])).toEqual([1, 2, 3]);
    expect(Array.from(binaryInputs[1])).toEqual([4, 5]);
  });

  it('preserves Zcash and Monero structured error classifier contracts', () => {
    const zcashErr = buildNativeRuntimeError('zcash-runtime', 'pcztCreate', {
      ok: false,
      errorJson: JSON.stringify({
        code: 'INSUFFICIENT_FUNDS',
        params: { deficit: 5000 },
        detail: 'not enough notes',
      }),
    });
    expect(readZcashRuntimeError(zcashErr)).toEqual({
      code: 'INSUFFICIENT_FUNDS',
      params: { deficit: 5000 },
      detail: 'not enough notes',
    });

    const xmrErr = buildNativeRuntimeError('monero-runtime', 'syncStep', {
      ok: false,
      errorJson: JSON.stringify({
        code: 'WALLET_NOT_OPEN',
        params: { op: 'syncStep' },
        detail: 'no wallet open',
      }),
    });
    expect(readXmrRuntimeError(xmrErr)).toEqual({
      code: 'WALLET_NOT_OPEN',
      params: { op: 'syncStep' },
      detail: 'no wallet open',
    });
  });

  it('decodes void, rawString, jsonParse, and binary results accurately', () => {
    expect(
      decodePrivacyChainResult('zcash-runtime', 'init', { ok: true }, 'void'),
    ).toBeUndefined();
    expect(
      decodePrivacyChainResult(
        'zcash-keys',
        'validateAddress',
        { ok: true, jsonResult: 'true' },
        'jsonParse',
      ),
    ).toBe(true);
    expect(
      decodePrivacyChainResult(
        'monero-runtime',
        'verifySignedTransaction',
        { ok: true, jsonResult: '"deadbeef"' },
        'jsonParse',
      ),
    ).toBe('deadbeef');
    expect(
      decodePrivacyChainResult(
        'zcash-runtime',
        'capabilities',
        { ok: true, jsonResult: '{"scan":true}' },
        'rawString',
      ),
    ).toBe('{"scan":true}');
    const bin = decodePrivacyChainResult(
      'zcash-runtime',
      'pcztProve',
      { ok: true, binaryResult: new Uint8Array([9, 8, 7]) },
      'binary',
    ) as Uint8Array;
    expect(Array.from(bin)).toEqual([9, 8, 7]);
  });

  it('guards WebAssembly.RuntimeError checks when globalThis.WebAssembly is undefined (Hermes)', () => {
    const originalWasm = globalThis.WebAssembly;
    try {
      Object.defineProperty(globalThis, 'WebAssembly', {
        value: undefined,
        configurable: true,
        writable: true,
      });
      expect(isWasmRuntimeError(new Error('boom'))).toBe(false);
      expect(isWasmRuntimeError('string error')).toBe(false);
      expect(isWasmRuntimeError(null)).toBe(false);
    } finally {
      Object.defineProperty(globalThis, 'WebAssembly', {
        value: originalWasm,
        configurable: true,
        writable: true,
      });
    }
  });

  it('forwards visibility changes to the registered native bridge', async () => {
    const seen: boolean[] = [];
    registerPrivacyChainNativeBridge({
      kind: 'mobile-nitro',
      configure: async () => ({ ok: true }),
      invokeAsync: async () => ({ ok: true }),
      cancelAll: async () => undefined,
      resetRuntime: async () => undefined,
      setPowerPolicy: async () => ({ ok: true }),
      onVisibilityChange: async (visible) => {
        seen.push(visible);
      },
    });

    await setPrivacyChainNativeVisibility(false);
    await setPrivacyChainNativeVisibility(true);
    expect(seen).toEqual([false, true]);
  });

  const maybeDescribeRealNative = hasLocalDesktopAddon
    ? describe
    : describe.skip;

  maybeDescribeRealNative(
    'real compiled Rust napi-rs addon end-to-end through sdkZcash & sdkXmrRuntime',
    () => {
      let tmpDir: string;
      let configureOk = false;

      beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-jest-native-'));
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const addon = require(LOCAL_DESKTOP_ADDON_INDEX) as {
          configure: IPrivacyChainNativeBridge['configure'];
          invokeSync: NonNullable<IPrivacyChainNativeBridge['invokeSync']>;
          invokeAsync: IPrivacyChainNativeBridge['invokeAsync'];
          cancelAll: IPrivacyChainNativeBridge['cancelAll'];
          resetRuntime: IPrivacyChainNativeBridge['resetRuntime'];
          setPowerPolicy: IPrivacyChainNativeBridge['setPowerPolicy'];
        };
        const cfg = addon.configure(tmpDir, '{}');
        configureOk = (cfg as { ok: boolean }).ok;

        registerPrivacyChainNativeBridge({
          kind: 'desktop-utility',
          configure: addon.configure,
          invokeAsync: addon.invokeAsync,
          cancelAll: addon.cancelAll,
          resetRuntime: addon.resetRuntime,
          setPowerPolicy: addon.setPowerPolicy,
        });
      });

      afterEach(async () => {
        const zcashApi = await zcashImpl.getZcashApi();
        await zcashApi.resetCarrier();
        resetPrivacyChainNativeBridge();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      });

      it('runs Zcash SDK and XMR SDK end-to-end against native Rust actors', async () => {
        expect(configureOk).toBe(true);
        const zcashApi = await zcashImpl.getZcashApi();
        const caps = await zcashApi.capabilities();
        expect(caps.scan).toBe(true);
        expect(caps.balance).toBe(true);
        expect(caps.history).toBe(true);
        expect(caps.spend).toBe(true);
        expect(caps.shieldTransparent).toBe(true);

        expect(
          await zcashApi.validateAddress({
            network: 'main',
            address: 'not-a-valid-zcash-address',
          }),
        ).toBe(false);

        const policy = await zcashApi.getTransactionPolicy({
          targetHeight: 3_000_000,
        });
        expect(policy).toBeDefined();

        const storageSelfTest = await zcashApi.runRuntimeSelfTest({
          stage: 'storage',
        });
        expect(storageSelfTest).toEqual({ stage: 'storage' });

        const diag = await zcashApi.diagnoseWalletDatabase({ network: 'main' });
        expect(diag.backend).toBe('sqlite-native-wal');
        expect(diag.databaseExists).toBe(false);
        expect(diag.location.carrier).toBe('desktop-utility-process');

        // Verify native Zcash runtime paths never touch WebAssembly globals (Hermes parity).
        const originalWasm = globalThis.WebAssembly;
        try {
          Object.defineProperty(globalThis, 'WebAssembly', {
            value: undefined,
            configurable: true,
            writable: true,
          });
          expect(
            await zcashApi.validateAddress({
              network: 'main',
              address: 'still-invalid-under-hermes',
            }),
          ).toBe(false);
        } finally {
          Object.defineProperty(globalThis, 'WebAssembly', {
            value: originalWasm,
            configurable: true,
            writable: true,
          });
        }

        const xmrApi = createXmrNativeRuntimeApi();
        const opened = JSON.parse(
          await xmrApi.openWallet('jest-xmr.db', 'mainnet'),
        ) as { dbName: string; network: string };
        expect(opened).toEqual({ dbName: 'jest-xmr.db', network: 'mainnet' });
        expect(fs.existsSync(path.join(tmpDir, 'jest-xmr.db'))).toBe(true);

        const accounts = JSON.parse(await xmrApi.listAccounts()) as {
          items: unknown[];
        };
        expect(accounts.items).toEqual([]);
        expect(await xmrApi.validateAddress('mainnet', 'invalid')).toBe(false);

        await xmrApi.closeWallet();
        const deleted = JSON.parse(
          await xmrApi.deleteWallet('jest-xmr.db'),
        ) as {
          deleted: boolean;
        };
        expect(deleted.deleted).toBe(true);
        expect(fs.existsSync(path.join(tmpDir, 'jest-xmr.db'))).toBe(false);
      });
    },
  );
});
