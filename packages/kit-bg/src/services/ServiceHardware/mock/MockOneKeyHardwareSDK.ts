import { EventEmitter } from 'events';

import { hexZeroPad } from '@ethersproject/bytes';
import { keccak256 } from '@ethersproject/keccak256';
import { TransactionTypes, serialize } from '@ethersproject/transactions';
import { PublicKey } from '@solana/web3.js';
import * as BitcoinJS from 'bitcoinjs-lib';

import {
  getBitcoinBip32,
  getBtcForkNetwork,
  initBitcoinEcc,
  tweakSigner,
} from '@onekeyhq/core/src/chains/btc/sdkBtc';
import { hashMessage } from '@onekeyhq/core/src/chains/evm/message';
import {
  BaseBip32KeyDeriver,
  ED25519Bip32KeyDeriver,
  ed25519,
  mnemonicToSeed,
  secp256k1,
  uncompressPublicKey,
} from '@onekeyhq/core/src/secret';
import { CoreSDKLoader } from '@onekeyhq/shared/src/hardware/instance';
import hexUtils from '@onekeyhq/shared/src/utils/hexUtils';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import type { UnsignedTransaction } from '@ethersproject/transactions';
import type {
  AllNetworkAddressParams,
  AllNetworkGetAddressParams,
  BTCAddress,
  BTCGetAddressParams,
  BTCGetPublicKeyParams,
  BTCPublicKey,
  BTCSignMessageParams,
  BTCSignTransactionParams,
  CommonParams,
  CoreApi,
  DeviceState,
  EVMAddress,
  EVMGetAddressParams,
  EVMGetPublicKeyParams,
  EVMPublicKey,
  EVMSignMessageParams,
  EVMSignTransactionParams,
  EVMSignTypedDataParams,
  EVMSignedTx,
  Features,
  SearchDevice,
  SignedTransaction,
  SolSignMessageParams,
  SolanaAddress,
  SolanaGetAddressParams,
  SolanaSignTransactionParams,
  SolanaSignedTx,
  UiResponseEvent,
} from '@onekeyfe/hd-core';

type IMockAllNetworkAddress = AllNetworkAddressParams & {
  success: boolean;
  payload?: Record<string, unknown>;
};

type IMockAllNetworkGetAddressParamsByLoop = AllNetworkGetAddressParams & {
  callbackId?: string;
  callbackIdFinish?: string;
  onLoopItemResponse?: (data?: IMockAllNetworkAddress) => void;
  onAllItemsResponse?: (
    data?: IMockAllNetworkAddress[],
    error?: unknown,
  ) => void;
};

// DEMO_ONLY: Fixed BIP39 test vector mnemonic used strictly by the Dev-Only virtual
// hardware wallet simulator so signatures and derived addresses are real and repeatable.
const DEMO_ONLY_HARDWARE_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

const ACTION_CANCELLED_CODE = 803;

type IMockDeviceSpec = {
  connectId: string;
  deviceId: string;
  serialNo: string;
  name: string;
  deviceType: SearchDevice['deviceType'];
  firmwareVersion: string;
  bleVersion: string;
};

const MOCK_DEVICES: IMockDeviceSpec[] = [
  {
    connectId: 'mock-ble-onekey-pro-01',
    deviceId: 'MOCK_ONEKEY_PRO_0001',
    serialNo: 'OKPRO-MOCK-0001',
    name: 'OneKey Pro (Mock)',
    deviceType: 'pro' as SearchDevice['deviceType'],
    firmwareVersion: '4.14.0',
    bleVersion: '1.10.0',
  },
  {
    connectId: 'mock-ble-onekey-classic1s-01',
    deviceId: 'MOCK_ONEKEY_CLASSIC1S_0001',
    serialNo: 'OKC1S-MOCK-0001',
    name: 'OneKey Classic 1S (Mock)',
    deviceType: 'classic1s' as SearchDevice['deviceType'],
    firmwareVersion: '3.10.0',
    bleVersion: '1.8.0',
  },
];

function parsePathSegments(path: string | number[]): number[] {
  if (Array.isArray(path)) {
    return path;
  }
  return String(path)
    .replace(/^m\/?/i, '')
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      const hardened = segment.endsWith("'");
      const idx = Number.parseInt(
        hardened ? segment.slice(0, -1) : segment,
        10,
      );
      return hardened ? idx + 0x80_00_00_00 : idx;
    });
}

function toFingerprintUint32(val: number | Uint8Array | Buffer): number {
  if (typeof val === 'number') {
    return val >>> 0;
  }
  return Buffer.from(val).readUInt32BE(0);
}

function formatPathString(path: string | number[]): string {
  if (typeof path === 'string') {
    return path.startsWith('m/') ? path : `m/${path}`;
  }
  return `m/${path
    .map((n) => (n >= 0x80_00_00_00 ? `${n - 0x80_00_00_00}'` : String(n)))
    .join('/')}`;
}

function buildMockFeatures(spec: IMockDeviceSpec): Features {
  const [major, minor, patch] = spec.firmwareVersion.split('.').map(Number);
  return {
    vendor: 'onekey.so',
    major_version: major,
    minor_version: minor,
    patch_version: patch,
    bootloader_mode: false,
    device_id: spec.deviceId,
    deviceId: spec.deviceId,
    serial_no: spec.serialNo,
    pin_protection: true,
    passphrase_protection: false,
    language: 'en-US',
    label: spec.name,
    initialized: true,
    revision: 'mock-rev-1',
    firmware_present: true,
    needs_backup: false,
    model: spec.deviceType === 'pro' ? 'OneKey Pro' : 'OneKey Classic 1S',
    fw_major: major,
    fw_minor: minor,
    fw_patch: patch,
    onekey_version: spec.firmwareVersion,
    onekey_device_type: spec.deviceType.toUpperCase(),
    onekey_serial: spec.serialNo,
    ble_ver: spec.bleVersion,
    ble_name: spec.name,
    unlocked: true,
    bootloader_version: '2.4.0',
    protocol: 'V1',
    mode: 'normal',
    deviceType: spec.deviceType,
    firmwareVersion: spec.firmwareVersion,
    bootloaderVersion: '2.4.0',
    boardVersion: '1.0.0',
    bleVersion: spec.bleVersion,
    sessionId: 'mock-session-01',
    safetyChecks: 0,
    autoLockDelayMs: 600_000,
    autoShutdownDelayMs: 600_000,
    displayRotation: 0,
    experimentalFeatures: false,
    wallpaperPath: null,
    brightness: 80,
    animationEnabled: true,
    tapToWake: true,
    hapticFeedback: true,
    deviceNameDisplayEnabled: true,
    airgapMode: false,
    fidoEnabled: false,
    usbLockEnabled: false,
    randomKeypad: false,
    capabilities: [],
  } as unknown as Features;
}

class MockOneKeyHardwareSDK extends EventEmitter {
  private seedPromise: Promise<Buffer> | undefined;

  private unlockedDevices = new Set<string>();

  private activePinResolver:
    | { resolve: (pin: string) => void; reject: (err: Error) => void }
    | undefined;

  private activeCancelHandlers = new Set<() => void>();

  private async getSeed(): Promise<Buffer> {
    if (!this.seedPromise) {
      this.seedPromise = mnemonicToSeed(DEMO_ONLY_HARDWARE_MNEMONIC);
    }
    return this.seedPromise;
  }

  private findDeviceSpec(connectId?: string | null, deviceId?: string | null) {
    return (
      MOCK_DEVICES.find(
        (d) =>
          (connectId && d.connectId === connectId) ||
          (deviceId && d.deviceId === deviceId),
      ) || MOCK_DEVICES[0]
    );
  }

  private buildKnownDevice(spec: IMockDeviceSpec) {
    return {
      connectId: spec.connectId,
      deviceId: spec.deviceId,
      deviceType: spec.deviceType,
      name: spec.name,
      features: buildMockFeatures(spec),
    };
  }

  private async deriveSecp256k1Key(path: string | number[]) {
    const seed = await this.getSeed();
    const deriver = new BaseBip32KeyDeriver(
      Buffer.from('Bitcoin seed'),
      secp256k1,
    );
    let key = deriver.generateMasterKeyFromSeed(seed);
    for (const segment of parsePathSegments(path)) {
      key = deriver.CKDPriv(key, segment);
    }
    const pubKey = deriver.N(key);
    return {
      privateKey: key.key,
      publicKeyCompressed: pubKey.key,
    };
  }

  private async deriveEd25519Key(path: string | number[]) {
    const seed = await this.getSeed();
    const deriver = new ED25519Bip32KeyDeriver(
      Buffer.from('ed25519 seed'),
      ed25519,
    );
    let key = deriver.generateMasterKeyFromSeed(seed);
    for (const segment of parsePathSegments(path)) {
      const hardenedSegment =
        segment >= 0x80_00_00_00 ? segment : segment + 0x80_00_00_00;
      key = deriver.CKDPriv(key, hardenedSegment);
    }
    const pubKey = ed25519.publicFromPrivate(key.key);
    return {
      privateKey: key.key,
      publicKey: pubKey,
    };
  }

  private async simulateUiInteraction({
    spec,
    requirePin = false,
    requireButton = false,
    autoConfirmDelayMs = 450,
  }: {
    spec: IMockDeviceSpec;
    requirePin?: boolean;
    requireButton?: boolean;
    autoConfirmDelayMs?: number;
  }) {
    const { UI_EVENT, UI_REQUEST } = await CoreSDKLoader();
    const device = this.buildKnownDevice(spec);
    let cancelled = false;

    const awaitWithCancel = (ms: number) =>
      new Promise<void>((resolve, reject) => {
        const timerRef: { id?: ReturnType<typeof setTimeout> } = {};
        const onCancel = () => {
          cancelled = true;
          if (timerRef.id !== undefined) {
            clearTimeout(timerRef.id);
          }
          reject(new Error('Action cancelled by user'));
        };
        this.activeCancelHandlers.add(onCancel);
        timerRef.id = setTimeout(() => {
          this.activeCancelHandlers.delete(onCancel);
          if (!cancelled) resolve();
        }, ms);
      });

    try {
      if (requirePin && !this.unlockedDevices.has(spec.connectId)) {
        this.emit(UI_EVENT, {
          type: UI_REQUEST.REQUEST_PIN,
          payload: {
            device,
            type: 'PinMatrixRequestType_Current',
          },
        });

        await new Promise<string>((resolve, reject) => {
          const autoUnlockTimer = setTimeout(
            () => {
              if (this.activePinResolver) {
                this.activePinResolver = undefined;
                resolve('123456');
              }
            },
            Math.max(autoConfirmDelayMs, 600),
          );

          const onCancel = () => {
            clearTimeout(autoUnlockTimer);
            this.activePinResolver = undefined;
            this.activeCancelHandlers.delete(onCancel);
            reject(new Error('Action cancelled by user'));
          };
          this.activeCancelHandlers.add(onCancel);
          this.activePinResolver = {
            resolve: (pin: string) => {
              clearTimeout(autoUnlockTimer);
              this.activeCancelHandlers.delete(onCancel);
              resolve(pin);
            },
            reject: (err: Error) => {
              clearTimeout(autoUnlockTimer);
              this.activeCancelHandlers.delete(onCancel);
              reject(err);
            },
          };
        });
        this.unlockedDevices.add(spec.connectId);
      }

      if (requireButton) {
        this.emit(UI_EVENT, {
          type: UI_REQUEST.REQUEST_BUTTON,
          payload: {
            device,
            code: 'ButtonRequest_ConfirmOutput',
          },
        });
        await awaitWithCancel(autoConfirmDelayMs);
      }
    } finally {
      this.emit(UI_EVENT, {
        type: UI_REQUEST.CLOSE_UI_WINDOW,
      });
    }
  }

  private cancelledFailure() {
    return {
      success: false as const,
      payload: {
        code: ACTION_CANCELLED_CODE,
        error: 'Action cancelled by user',
      },
    };
  }

  async init() {
    return Promise.resolve(true);
  }

  async dispose() {
    this.removeAllListeners();
    return Promise.resolve();
  }

  cancel() {
    const handlers = Array.from(this.activeCancelHandlers);
    this.activeCancelHandlers.clear();
    for (const h of handlers) {
      h();
    }
  }

  uiResponse(response: UiResponseEvent) {
    if (response.type === 'ui-receive_pin' && this.activePinResolver) {
      const resolver = this.activePinResolver;
      this.activePinResolver = undefined;
      resolver.resolve(String(response.payload || '123456'));
    }
  }

  async searchDevices() {
    await new Promise((r) => setTimeout(r, 150));
    const payload: SearchDevice[] = MOCK_DEVICES.map((spec) => ({
      connectId: spec.connectId,
      deviceId: spec.deviceId,
      serialNo: spec.serialNo,
      uuid: spec.connectId,
      deviceType: spec.deviceType,
      name: spec.name,
      commType: 'ble',
    }));
    return {
      success: true as const,
      payload,
    };
  }

  async getFeatures(connectId?: string) {
    const spec = this.findDeviceSpec(connectId);
    return {
      success: true as const,
      payload: buildMockFeatures(spec),
    };
  }

  async getPassphraseState(connectId?: string) {
    void connectId;
    return {
      success: true as const,
      payload: '',
    };
  }

  async deviceVerify() {
    return {
      success: true as const,
      payload: {
        is_verified: true,
      },
    };
  }

  async checkFirmwareRelease() {
    return { success: true as const, payload: { status: 'valid' } };
  }

  async checkBLEFirmwareRelease() {
    return { success: true as const, payload: { status: 'valid' } };
  }

  async checkBootloaderRelease() {
    return { success: true as const, payload: { status: 'valid' } };
  }

  async checkBridgeStatus() {
    return { success: true as const, payload: true };
  }

  async getDeviceState(connectId?: string): Promise<{
    success: true;
    payload: DeviceState;
  }> {
    const spec = this.findDeviceSpec(connectId);
    return {
      success: true,
      payload: {
        schemaVersion: 1,
        revision: 1,
        updatedAt: Date.now(),
        protocol: 'V1',
        protocolVersion: 1,
        identity: {
          deviceId: spec.deviceId,
          serialNo: spec.serialNo,
          deviceType: spec.deviceType,
          firmwareType: 'universal' as DeviceState['identity']['firmwareType'],
          vendor: 'onekey.so',
          label: spec.name,
          model: spec.deviceType === 'pro' ? 'OneKey Pro' : 'OneKey Classic 1S',
          bleName: spec.name,
        },
        status: {
          mode: 'normal',
          initialized: true,
          unlocked: true,
          firmwarePresent: true,
          backupRequired: false,
          noBackup: false,
          unfinishedBackup: false,
          recoveryMode: false,
          passphraseProtection: false,
          pinProtection: true,
          attachToPinEnabled: false,
          unlockedAttachPin: false,
        },
        settings: {
          language: 'en-US',
          bleEnabled: true,
          sdCardPresent: false,
          sdProtection: false,
          wipeCodeProtection: false,
          passphraseAlwaysOnDevice: false,
          safetyChecks: 0,
          autoLockDelayMs: 600_000,
          autoShutdownDelayMs: 600_000,
          displayRotation: 0,
          experimentalFeatures: false,
          wallpaperPath: null,
          brightness: 80,
          animationEnabled: true,
          tapToWake: true,
          hapticFeedback: true,
          deviceNameDisplayEnabled: true,
          airgapMode: false,
          fidoEnabled: false,
          usbLockEnabled: false,
          randomKeypad: false,
        },
        versions: {
          firmware: spec.firmwareVersion,
          bootloader: '2.4.0',
          board: '1.0.0',
          ble: spec.bleVersion,
        },
        capabilities: [],
      },
    };
  }

  async deviceSupportFeatures(connectId?: string) {
    const spec = this.findDeviceSpec(connectId);
    return {
      success: true as const,
      payload: {
        inputPinOnSoftware: { support: true },
        modifyHomescreen: { support: false },
        device: this.buildKnownDevice(spec),
      },
    };
  }

  async deviceUnlock(connectId?: string) {
    const spec = this.findDeviceSpec(connectId);
    try {
      await this.simulateUiInteraction({ spec, requirePin: true });
    } catch {
      return this.cancelledFailure();
    }
    return {
      success: true as const,
      payload: buildMockFeatures(spec),
    };
  }

  async switchTransport() {
    return { success: true as const, payload: true };
  }

  async preInitialize() {
    return { success: true as const, payload: true };
  }

  async deviceGetOnboardingStatus() {
    return { success: true as const, payload: { finished: true } };
  }

  async getLogs() {
    return { success: true as const, payload: [] };
  }

  async uploadPortfolio() {
    return { success: true as const, payload: true };
  }

  private async buildEvmAddress(path: string | number[]): Promise<EVMAddress> {
    const { publicKeyCompressed } = await this.deriveSecp256k1Key(path);
    const uncompressed = uncompressPublicKey('secp256k1', publicKeyCompressed);
    const address = `0x${keccak256(uncompressed.slice(-64)).slice(-40)}`;
    return {
      path: formatPathString(path),
      address,
    };
  }

  private async buildBtcPublicKey(
    path: string | number[],
    coin = 'btc',
  ): Promise<BTCPublicKey> {
    initBitcoinEcc();
    const seed = await this.getSeed();
    const network = getBtcForkNetwork(coin);
    const bip32 = getBitcoinBip32();
    const root = bip32.fromSeed(seed, network);
    const pathStr = formatPathString(path);
    const node = root.derivePath(pathStr);
    const xpub = node.neutered().toBase58();
    const rootFingerprint = toFingerprintUint32(root.fingerprint);
    return {
      path: pathStr,
      node: {
        depth: node.depth,
        fingerprint: toFingerprintUint32(node.parentFingerprint),
        child_num: node.index,
        chain_code: Buffer.from(node.chainCode).toString('hex'),
        private_key: undefined,
        public_key: Buffer.from(node.publicKey).toString('hex'),
      },
      xpub,
      root_fingerprint: rootFingerprint,
      xpubSegwit: xpub,
    };
  }

  private async buildSolAddress(
    path: string | number[],
  ): Promise<SolanaAddress> {
    const { publicKey } = await this.deriveEd25519Key(path);
    const address = new PublicKey(publicKey).toBase58();
    return {
      path: formatPathString(path),
      address,
    };
  }

  async evmGetAddress(
    connectId: string,
    deviceId: string,
    params: CommonParams &
      (EVMGetAddressParams | { bundle?: EVMGetAddressParams[] }),
  ) {
    const spec = this.findDeviceSpec(connectId, deviceId);
    if ('bundle' in params && Array.isArray(params.bundle)) {
      const items = await Promise.all(
        params.bundle.map((item) => this.buildEvmAddress(item.path)),
      );
      return { success: true as const, payload: items };
    }
    const single = params as EVMGetAddressParams;
    if (single.showOnOneKey) {
      await this.simulateUiInteraction({ spec, requireButton: true });
    }
    return {
      success: true as const,
      payload: await this.buildEvmAddress(single.path),
    };
  }

  async evmGetPublicKey(
    connectId: string,
    deviceId: string,
    params: CommonParams &
      (EVMGetPublicKeyParams | { bundle?: EVMGetPublicKeyParams[] }),
  ) {
    void connectId;
    void deviceId;
    const deriveOne = async (p: string | number[]): Promise<EVMPublicKey> => {
      const btcPub = await this.buildBtcPublicKey(p, 'btc');
      return {
        path: btcPub.path,
        pub: btcPub.node.public_key ?? '',
        publicKey: btcPub.node.public_key,
        node: btcPub.node,
        xpub: btcPub.xpub,
      };
    };
    if ('bundle' in params && Array.isArray(params.bundle)) {
      return {
        success: true as const,
        payload: await Promise.all(params.bundle.map((b) => deriveOne(b.path))),
      };
    }
    return {
      success: true as const,
      payload: await deriveOne((params as EVMGetPublicKeyParams).path),
    };
  }

  async evmSignTransaction(
    connectId: string,
    deviceId: string,
    params: CommonParams & EVMSignTransactionParams,
  ) {
    const spec = this.findDeviceSpec(connectId, deviceId);
    try {
      await this.simulateUiInteraction({
        spec,
        requirePin: true,
        requireButton: true,
      });
    } catch {
      return this.cancelledFailure();
    }

    const { privateKey } = await this.deriveSecp256k1Key(params.path);
    const tx = params.transaction as Record<string, unknown>;
    const unsignedTx: UnsignedTransaction = {
      to: typeof tx.to === 'string' && tx.to ? tx.to : undefined,
      nonce: Number(tx.nonce ?? 0),
      gasLimit: tx.gasLimit as string,
      data: (tx.data as string) || '0x',
      value: (tx.value as string) || '0x0',
      chainId: Number(tx.chainId ?? 1),
      ...(tx.maxFeePerGas
        ? {
            type: TransactionTypes.eip1559,
            maxFeePerGas: tx.maxFeePerGas as string,
            maxPriorityFeePerGas: tx.maxPriorityFeePerGas as string,
          }
        : {
            gasPrice: tx.gasPrice as string,
          }),
    };
    const digest = keccak256(serialize(unsignedTx));
    const sig65 = secp256k1.sign(
      privateKey,
      Buffer.from(digest.slice(2), 'hex'),
    );
    const sig = sig65.subarray(0, 64);
    const recoveryParam = sig65[64];
    const r = hexZeroPad(`0x${sig.subarray(0, 32).toString('hex')}`, 32);
    const s = hexZeroPad(`0x${sig.subarray(32, 64).toString('hex')}`, 32);

    const payload: EVMSignedTx = {
      v: hexUtils.addHexPrefix(recoveryParam.toString(16)),
      r,
      s,
    };
    return { success: true as const, payload };
  }

  async evmSignMessage(
    connectId: string,
    deviceId: string,
    params: CommonParams & EVMSignMessageParams,
  ) {
    const spec = this.findDeviceSpec(connectId, deviceId);
    try {
      await this.simulateUiInteraction({
        spec,
        requirePin: true,
        requireButton: true,
      });
    } catch {
      return this.cancelledFailure();
    }

    const { privateKey } = await this.deriveSecp256k1Key(params.path);
    const { address } = await this.buildEvmAddress(params.path);
    const msgHex = hexUtils.addHexPrefix(params.messageHex);
    const msgHash = hashMessage({
      messageType: EMessageTypesEth.PERSONAL_SIGN,
      message: msgHex,
    });
    const sig65 = secp256k1.sign(
      privateKey,
      Buffer.from(hexUtils.stripHexPrefix(msgHash), 'hex'),
    );
    const sig = sig65.subarray(0, 64);
    const recId = sig65[64];
    const signature = hexUtils.addHexPrefix(
      Buffer.concat([sig, Buffer.from([recId + 27])]).toString('hex'),
    );
    const payload: { address: string; signature: string } = {
      address,
      signature,
    };
    return { success: true as const, payload };
  }

  async evmSignTypedData(
    connectId: string,
    deviceId: string,
    params: CommonParams & EVMSignTypedDataParams,
  ) {
    const spec = this.findDeviceSpec(connectId, deviceId);
    try {
      await this.simulateUiInteraction({
        spec,
        requirePin: true,
        requireButton: true,
      });
    } catch {
      return this.cancelledFailure();
    }

    const { privateKey } = await this.deriveSecp256k1Key(params.path);
    const { address } = await this.buildEvmAddress(params.path);

    let digestHex: string;
    if (params.domainHash && params.messageHash) {
      const domainBuf = Buffer.from(
        hexUtils.stripHexPrefix(params.domainHash),
        'hex',
      );
      const msgBuf = Buffer.from(
        hexUtils.stripHexPrefix(params.messageHash),
        'hex',
      );
      digestHex = keccak256(
        Buffer.concat([Buffer.from('1901', 'hex'), domainBuf, msgBuf]),
      );
    } else {
      digestHex = hashMessage({
        messageType: params.metamaskV4Compat
          ? EMessageTypesEth.TYPED_DATA_V4
          : EMessageTypesEth.TYPED_DATA_V3,
        message: JSON.stringify(params.data),
      });
    }

    const sig65 = secp256k1.sign(
      privateKey,
      Buffer.from(hexUtils.stripHexPrefix(digestHex), 'hex'),
    );
    const sig = sig65.subarray(0, 64);
    const recId = sig65[64];
    const signature = hexUtils.addHexPrefix(
      Buffer.concat([sig, Buffer.from([recId + 27])]).toString('hex'),
    );
    const payload: { address: string; signature: string } = {
      address,
      signature,
    };
    return { success: true as const, payload };
  }

  async btcGetPublicKey(
    connectId: string,
    deviceId: string,
    params: CommonParams &
      (BTCGetPublicKeyParams | { bundle?: BTCGetPublicKeyParams[] }),
  ) {
    void connectId;
    void deviceId;
    if ('bundle' in params && Array.isArray(params.bundle)) {
      return {
        success: true as const,
        payload: await Promise.all(
          params.bundle.map((b) => this.buildBtcPublicKey(b.path, b.coin)),
        ),
      };
    }
    const single = params as BTCGetPublicKeyParams;
    return {
      success: true as const,
      payload: await this.buildBtcPublicKey(single.path, single.coin),
    };
  }

  async btcGetAddress(
    connectId: string,
    deviceId: string,
    params: CommonParams &
      (BTCGetAddressParams | { bundle?: BTCGetAddressParams[] }),
  ) {
    void connectId;
    void deviceId;
    initBitcoinEcc();
    const seed = await this.getSeed();
    const bip32 = getBitcoinBip32();

    const deriveBtcAddr = (item: BTCGetAddressParams): BTCAddress => {
      const network = getBtcForkNetwork(item.coin || 'btc');
      const pathStr = formatPathString(item.path);
      const node = bip32.fromSeed(seed, network).derivePath(pathStr);
      const segments = parsePathSegments(pathStr);
      const purpose = segments[0] ?? 84 + 0x80_00_00_00;
      let address = '';
      if (purpose === 86 + 0x80_00_00_00) {
        address =
          BitcoinJS.payments.p2tr({
            internalPubkey: Buffer.from(node.publicKey).subarray(1, 33),
            network,
          }).address || '';
      } else if (purpose === 49 + 0x80_00_00_00) {
        address =
          BitcoinJS.payments.p2sh({
            redeem: BitcoinJS.payments.p2wpkh({
              pubkey: Buffer.from(node.publicKey),
              network,
            }),
            network,
          }).address || '';
      } else if (purpose === 44 + 0x80_00_00_00) {
        address =
          BitcoinJS.payments.p2pkh({
            pubkey: Buffer.from(node.publicKey),
            network,
          }).address || '';
      } else {
        address =
          BitcoinJS.payments.p2wpkh({
            pubkey: Buffer.from(node.publicKey),
            network,
          }).address || '';
      }
      return {
        address,
        path: pathStr,
      };
    };

    if ('bundle' in params && Array.isArray(params.bundle)) {
      return {
        success: true as const,
        payload: params.bundle.map(deriveBtcAddr),
      };
    }
    return {
      success: true as const,
      payload: deriveBtcAddr(params as BTCGetAddressParams),
    };
  }

  async btcSignTransaction(
    connectId: string,
    deviceId: string,
    params: CommonParams & BTCSignTransactionParams,
  ) {
    const spec = this.findDeviceSpec(connectId, deviceId);
    try {
      await this.simulateUiInteraction({
        spec,
        requirePin: true,
        requireButton: true,
      });
    } catch {
      return this.cancelledFailure();
    }

    initBitcoinEcc();
    const seed = await this.getSeed();
    const network = getBtcForkNetwork(params.coin || 'btc');
    const bip32 = getBitcoinBip32();
    const root = bip32.fromSeed(seed, network);
    const psbt = new BitcoinJS.Psbt({ network });

    const refMap = new Map<string, (typeof params.refTxs)[number]>();
    for (const ref of params.refTxs || []) {
      refMap.set(ref.hash, ref);
    }

    const inputSigners: Array<{
      path: string;
      isTaproot: boolean;
    }> = [];

    for (const input of params.inputs) {
      const pathStr = formatPathString(input.address_n ?? []);
      const node = root.derivePath(pathStr);
      const isTaproot = input.script_type === 'SPENDTAPROOT';
      const isP2sh = input.script_type === 'SPENDP2SHWITNESS';
      const isLegacy = input.script_type === 'SPENDADDRESS';

      let scriptPubKey: Buffer;
      const refTx = refMap.get(input.prev_hash);
      const refOut = refTx?.bin_outputs?.[input.prev_index];
      if (refOut?.script_pubkey) {
        scriptPubKey = Buffer.from(refOut.script_pubkey, 'hex');
      } else if (isTaproot) {
        scriptPubKey = Buffer.from(
          BitcoinJS.payments.p2tr({
            internalPubkey: Buffer.from(node.publicKey).subarray(1, 33),
            network,
          }).output!,
        );
      } else {
        scriptPubKey = Buffer.from(
          BitcoinJS.payments.p2wpkh({
            pubkey: Buffer.from(node.publicKey),
            network,
          }).output!,
        );
      }

      if (isLegacy && refTx) {
        const legacyTx = new BitcoinJS.Transaction();
        legacyTx.version = refTx.version ?? 2;
        legacyTx.locktime = refTx.lock_time ?? 0;
        for (const rIn of refTx.inputs || []) {
          legacyTx.addInput(
            Buffer.from(Buffer.from(rIn.prev_hash, 'hex').toReversed()),
            rIn.prev_index,
            rIn.sequence,
            Buffer.from(rIn.script_sig || '', 'hex'),
          );
        }
        for (const rOut of refTx.bin_outputs || []) {
          legacyTx.addOutput(
            Buffer.from(rOut.script_pubkey, 'hex'),
            BigInt(rOut.amount),
          );
        }
        psbt.addInput({
          hash: input.prev_hash,
          index: input.prev_index,
          nonWitnessUtxo: legacyTx.toBuffer(),
        });
      } else {
        const inputData: Parameters<BitcoinJS.Psbt['addInput']>[0] = {
          hash: input.prev_hash,
          index: input.prev_index,
          witnessUtxo: {
            script: scriptPubKey,
            value: BigInt(input.amount),
          },
        };
        if (isTaproot) {
          inputData.tapInternalKey = Buffer.from(node.publicKey).subarray(
            1,
            33,
          );
        } else if (isP2sh) {
          inputData.redeemScript = BitcoinJS.payments.p2wpkh({
            pubkey: Buffer.from(node.publicKey),
            network,
          }).output;
        }
        psbt.addInput(inputData);
      }

      inputSigners.push({ path: pathStr, isTaproot });
    }

    for (const out of params.outputs) {
      if (out.script_type === 'PAYTOOPRETURN' && out.op_return_data) {
        psbt.addOutput({
          script: BitcoinJS.script.compile([
            BitcoinJS.opcodes.OP_RETURN,
            Buffer.from(out.op_return_data, 'hex'),
          ]),
          value: 0n,
        });
      } else if (out.address) {
        psbt.addOutput({
          address: out.address,
          value: BigInt(out.amount),
        });
      } else if (out.address_n) {
        const changeNode = root.derivePath(formatPathString(out.address_n));
        const changeAddr =
          out.script_type === 'PAYTOTAPROOT'
            ? BitcoinJS.payments.p2tr({
                internalPubkey: Buffer.from(changeNode.publicKey).subarray(
                  1,
                  33,
                ),
                network,
              }).address!
            : BitcoinJS.payments.p2wpkh({
                pubkey: Buffer.from(changeNode.publicKey),
                network,
              }).address!;
        psbt.addOutput({
          address: changeAddr,
          value: BigInt(out.amount),
        });
      }
    }

    inputSigners.forEach((signerInfo, idx) => {
      const node = root.derivePath(signerInfo.path);
      const signer = signerInfo.isTaproot
        ? tweakSigner(
            Buffer.from(node.privateKey!),
            Buffer.from(node.publicKey),
          )
        : node;
      psbt.signInput(idx, signer as unknown as BitcoinJS.Signer);
    });
    psbt.finalizeAllInputs();

    const payload: SignedTransaction = {
      signatures: [],
      serializedTx: psbt.extractTransaction().toHex(),
    };
    return { success: true as const, payload };
  }

  async btcSignMessage(
    connectId: string,
    deviceId: string,
    params: CommonParams & BTCSignMessageParams,
  ) {
    const spec = this.findDeviceSpec(connectId, deviceId);
    try {
      await this.simulateUiInteraction({
        spec,
        requirePin: true,
        requireButton: true,
      });
    } catch {
      return this.cancelledFailure();
    }
    const { privateKey } = await this.deriveSecp256k1Key(params.path);
    const addrRes = await this.btcGetAddress(connectId, deviceId, {
      path: params.path,
      coin: params.coin,
    });
    const addr = (addrRes.payload as BTCAddress).address;
    const msgHash = Buffer.from(
      hexUtils.stripHexPrefix(keccak256(Buffer.from(params.messageHex, 'hex'))),
      'hex',
    );
    const sig65 = secp256k1.sign(privateKey, msgHash);
    const sig = sig65.subarray(0, 64);
    const recId = sig65[64];
    return {
      success: true as const,
      payload: {
        address: addr,
        signature: Buffer.concat([Buffer.from([27 + recId]), sig]).toString(
          'base64',
        ),
      },
    };
  }

  async solGetAddress(
    connectId: string,
    deviceId: string,
    params: CommonParams &
      (SolanaGetAddressParams | { bundle?: SolanaGetAddressParams[] }),
  ) {
    void connectId;
    void deviceId;
    if ('bundle' in params && Array.isArray(params.bundle)) {
      return {
        success: true as const,
        payload: await Promise.all(
          params.bundle.map((b) => this.buildSolAddress(b.path)),
        ),
      };
    }
    return {
      success: true as const,
      payload: await this.buildSolAddress(
        (params as SolanaGetAddressParams).path,
      ),
    };
  }

  async solSignTransaction(
    connectId: string,
    deviceId: string,
    params: CommonParams & SolanaSignTransactionParams,
  ) {
    const spec = this.findDeviceSpec(connectId, deviceId);
    try {
      await this.simulateUiInteraction({
        spec,
        requirePin: true,
        requireButton: true,
      });
    } catch {
      return this.cancelledFailure();
    }
    const { privateKey } = await this.deriveEd25519Key(params.path);
    const sig = ed25519.sign(
      privateKey,
      Buffer.from(params.rawTx || '', 'hex'),
    );
    const payload: SolanaSignedTx = {
      path: formatPathString(params.path),
      signature: Buffer.from(sig).toString('hex'),
    };
    return { success: true as const, payload };
  }

  async solSignMessage(
    connectId: string,
    deviceId: string,
    params: CommonParams & SolSignMessageParams,
  ) {
    const spec = this.findDeviceSpec(connectId, deviceId);
    try {
      await this.simulateUiInteraction({
        spec,
        requirePin: true,
        requireButton: true,
      });
    } catch {
      return this.cancelledFailure();
    }
    const { privateKey } = await this.deriveEd25519Key(params.path);
    const sig = ed25519.sign(
      privateKey,
      Buffer.from(params.messageHex || '', 'hex'),
    );
    return {
      success: true as const,
      payload: {
        signature: Buffer.from(sig).toString('hex'),
      },
    };
  }

  async allNetworkGetAddress(
    connectId: string,
    deviceId: string,
    params: CommonParams & AllNetworkGetAddressParams,
  ) {
    const spec = this.findDeviceSpec(connectId, deviceId);
    try {
      await this.simulateUiInteraction({
        spec,
        requirePin: true,
        requireButton: false,
        autoConfirmDelayMs: 300,
      });
    } catch {
      return this.cancelledFailure();
    }

    const seed = await this.getSeed();
    initBitcoinEcc();
    const rootFingerprint = toFingerprintUint32(
      getBitcoinBip32().fromSeed(seed).fingerprint,
    );

    const resolveItem = async (
      item: AllNetworkAddressParams,
    ): Promise<IMockAllNetworkAddress> => {
      const pathStr = formatPathString(item.path);
      if (item.network === 'btc' || item.network === 'tbtc') {
        const pub = await this.buildBtcPublicKey(item.path, item.network);
        return {
          ...item,
          path: pathStr,
          success: true,
          payload: {
            ...pub,
            rootFingerprint,
          },
        };
      }
      if (item.network === 'sol') {
        const solAddr = await this.buildSolAddress(item.path);
        return {
          ...item,
          path: pathStr,
          success: true,
          payload: {
            address: solAddr.address,
            pub: solAddr.address,
            publicKey: solAddr.address,
            rootFingerprint,
          },
        };
      }
      // Default secp256k1 EVM-style address
      const evmAddr = await this.buildEvmAddress(item.path);
      const { publicKeyCompressed } = await this.deriveSecp256k1Key(item.path);
      return {
        ...item,
        path: pathStr,
        success: true,
        payload: {
          address: evmAddr.address,
          pub: publicKeyCompressed.toString('hex'),
          publicKey: publicKeyCompressed.toString('hex'),
          rootFingerprint,
        },
      };
    };

    const items = await Promise.all((params.bundle || []).map(resolveItem));
    return {
      success: true as const,
      payload: items,
    };
  }

  async allNetworkGetAddressByLoop(
    connectId: string,
    deviceId: string,
    params: CommonParams & IMockAllNetworkGetAddressParamsByLoop,
  ) {
    const res = await this.allNetworkGetAddress(connectId, deviceId, params);
    if (res.success && Array.isArray(res.payload)) {
      for (const item of res.payload) {
        params.onLoopItemResponse?.(item);
      }
      params.onAllItemsResponse?.(res.payload);
    } else if (!res.success) {
      params.onAllItemsResponse?.(undefined, res);
    }
    return res;
  }
}

let cachedMockSdkInstance: MockOneKeyHardwareSDK | undefined;

export async function createMockOneKeyHardwareSDK(): Promise<CoreApi> {
  if (!cachedMockSdkInstance) {
    cachedMockSdkInstance = new MockOneKeyHardwareSDK();
  }
  return Promise.resolve(cachedMockSdkInstance as unknown as CoreApi);
}
