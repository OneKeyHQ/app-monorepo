/* oxlint-disable @cspell/spellchecker */
import { HardwareErrorCode } from '@onekeyfe/hd-shared';
import axios from 'axios';

import { ethers } from '@onekeyhq/core/src/chains/evm/sdkEvm/ethers';
import {
  PQ_DEMO_ALGORITHM,
  PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY,
  PQ_DEMO_DEFAULT_RPC_URL,
  PQ_DEMO_GAS_LIMIT,
  PQ_DEMO_MAX_FEE_PER_GAS,
  PQ_DEMO_MAX_PRIORITY_FEE_PER_GAS,
  buildPQUnsignedEip1559Tx,
  computePQAccountExecuteData,
  computePQTokenTransferData,
  computePQUnsignedEip1559Hash,
  predictCreateAddress,
} from '@onekeyhq/core/src/chains/evm/sdkEvm/pqDemo';
import { PQ_DEMO_LEANSPHINCS_RUNTIME_CODEHASH } from '@onekeyhq/core/src/chains/evm/sdkEvm/pqDemoArtifacts';

import {
  assertPQDistinctNonZeroAddresses,
  executeEvmPQDualSignTransaction,
} from './pqDevnetManager';

jest.mock('axios', () => ({
  __esModule: true,
  default: {
    post: jest.fn(),
  },
}));

const OWNER_PRIV =
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const OWNER_WALLET = new ethers.Wallet(OWNER_PRIV);
const OWNER = OWNER_WALLET.address;
const PUBLIC_KEY = `0x${Array.from({ length: 40 }, (_, i) =>
  (i + 1).toString(16).padStart(2, '0'),
).join('')}`;
const PQ_SIGNATURE = `0x${Array.from({ length: 6772 }, (_, i) =>
  (i % 251).toString(16).padStart(2, '0'),
).join('')}`;
const SESSION_ID = '0x000102030405060708090a0b0c0d0e0f';

describe('pqDevnetManager', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  test('assertPQDistinctNonZeroAddresses enforces non-zero distinct addresses', () => {
    const a = ethers.utils.getAddress(`0x${'11'.repeat(20)}`);
    const b = ethers.utils.getAddress(`0x${'22'.repeat(20)}`);
    const c = ethers.utils.getAddress(`0x${'33'.repeat(20)}`);
    expect(assertPQDistinctNonZeroAddresses(a, b, c)).toEqual({
      owner: a,
      account: b,
      token: c,
    });
    expect(() => assertPQDistinctNonZeroAddresses(a, a, c)).toThrow(
      'distinct non-zero',
    );
    expect(() =>
      assertPQDistinctNonZeroAddresses(a, ethers.constants.AddressZero, c),
    ).toThrow('must be non-zero');
  });

  test('executeEvmPQDualSignTransaction predicts, creates session, deploys/verifies, dual-signs once, verifies digest, and simulates', async () => {
    const deployerAddress = new ethers.Wallet(
      PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY,
    ).address;
    const expectedVerifier = predictCreateAddress(deployerAddress, 0);
    const expectedToken = predictCreateAddress(deployerAddress, 1);
    const expectedAccount = predictCreateAddress(deployerAddress, 2);

    const callOrder: string[] = [];
    let deployerNonce = 0;
    let verifierDeployed = false;
    let tokenDeployed = false;
    let accountDeployed = false;
    let accountMusdcBalance = ethers.BigNumber.from(0);
    const ownerEoaNonce = 7;

    const realKeccak256 = ethers.utils.keccak256;
    jest
      .spyOn(ethers.utils, 'keccak256')
      .mockImplementation((data: ethers.utils.BytesLike) => {
        if (data === '0x706f776572') {
          return PQ_DEMO_LEANSPHINCS_RUNTIME_CODEHASH;
        }
        return realKeccak256(data);
      });

    jest.spyOn(ethers.providers, 'JsonRpcProvider').mockImplementation(() => {
      const provider = {
        getNetwork: jest.fn().mockResolvedValue({ chainId: 31_337 }),
        getBalance: jest.fn(async (addr: string) => {
          if (addr.toLowerCase() === deployerAddress.toLowerCase()) {
            return ethers.utils.parseEther('100');
          }
          return ethers.utils.parseEther('1');
        }),
        getTransactionCount: jest.fn(async (addr: string) => {
          if (addr.toLowerCase() === deployerAddress.toLowerCase()) {
            return deployerNonce;
          }
          return ownerEoaNonce;
        }),
        getCode: jest.fn(async (addr: string) => {
          if (
            addr.toLowerCase() === expectedVerifier.toLowerCase() &&
            verifierDeployed
          ) {
            return '0x706f776572';
          }
          if (
            addr.toLowerCase() === expectedToken.toLowerCase() &&
            tokenDeployed
          ) {
            return '0x6000';
          }
          if (
            addr.toLowerCase() === expectedAccount.toLowerCase() &&
            accountDeployed
          ) {
            return '0x6000';
          }
          return '0x';
        }),
        call: jest.fn(async (tx: { to?: string }) => {
          callOrder.push(`eth_call:${tx.to}`);
          return '0x';
        }),
        resolveName: jest.fn(async (name: string) => name),
        sendTransaction: jest.fn(),
      };
      return provider as never;
    });

    jest.spyOn(ethers, 'Wallet').mockImplementation((() => ({
      address: deployerAddress,
      getBalance: jest.fn().mockResolvedValue(ethers.utils.parseEther('100')),
      sendTransaction: jest.fn(async () => {
        callOrder.push('deploy:LeanSphincs');
        verifierDeployed = true;
        deployerNonce = 1;
        return {
          wait: jest.fn().mockResolvedValue({
            status: 1,
            contractAddress: expectedVerifier,
          }),
        };
      }),
    })) as never);

    let contractFactoryCount = 0;
    jest.spyOn(ethers, 'ContractFactory').mockImplementation(() => {
      contractFactoryCount += 1;
      const isUsdc = contractFactoryCount === 1;
      return {
        deploy: jest.fn(async () => {
          if (isUsdc) {
            callOrder.push('deploy:MockUSDC');
            tokenDeployed = true;
            deployerNonce = 2;
            return {
              address: expectedToken,
              deployed: jest.fn().mockResolvedValue(undefined),
            };
          }
          callOrder.push('deploy:LeanAccount');
          accountDeployed = true;
          deployerNonce = 3;
          return {
            address: expectedAccount,
            deployed: jest.fn().mockResolvedValue(undefined),
          };
        }),
      } as never;
    });

    jest.spyOn(ethers, 'Contract').mockImplementation((addr: string) => {
      if (addr.toLowerCase() === expectedToken.toLowerCase()) {
        return {
          balanceOf: jest.fn(async () => accountMusdcBalance),
          mint: jest.fn(async (_to: string, amt: number) => {
            callOrder.push('mint:MockUSDC');
            accountMusdcBalance = ethers.BigNumber.from(amt);
            return { wait: jest.fn().mockResolvedValue({ status: 1 }) };
          }),
        } as never;
      }
      return {
        owner: jest.fn().mockResolvedValue(OWNER),
        verifier: jest.fn().mockResolvedValue(expectedVerifier),
        publicKey: jest.fn().mockResolvedValue(PUBLIC_KEY),
        nonce: jest.fn().mockResolvedValue(ethers.BigNumber.from(0)),
      } as never;
    });

    const sdk = {
      evmGetAddress: jest.fn(async () => {
        callOrder.push('sdk:evmGetAddress');
        return { success: true, payload: { address: OWNER } };
      }),
      evmPQCreateSession: jest.fn(async () => {
        callOrder.push('sdk:evmPQCreateSession');
        return {
          success: true,
          payload: {
            sessionId: SESSION_ID,
            publicKey: PUBLIC_KEY,
            owner: OWNER,
            algorithm: PQ_DEMO_ALGORITHM,
          },
        };
      }),
      evmPQSignTransfer: jest.fn(async () => {
        callOrder.push('sdk:evmPQSignTransfer');
        const transferData = computePQTokenTransferData({ recipient: OWNER });
        const executeData = computePQAccountExecuteData({
          token: expectedToken,
          transferData,
          pqSignature: PQ_SIGNATURE,
        });
        const unsignedTx = buildPQUnsignedEip1559Tx({
          account: expectedAccount,
          nonce: ownerEoaNonce,
          executeData,
        });
        const unsignedHash = computePQUnsignedEip1559Hash(unsignedTx);
        // eslint-disable-next-line no-underscore-dangle
        const sig = OWNER_WALLET._signingKey().signDigest(unsignedHash);
        return {
          success: true,
          payload: {
            sessionId: SESSION_ID,
            owner: OWNER,
            algorithm: PQ_DEMO_ALGORITHM,
            pqSignature: PQ_SIGNATURE,
            unsignedHash,
            r: sig.r,
            s: sig.s,
            yParity: sig.recoveryParam,
          },
        };
      }),
      cancel: jest.fn(),
    };

    const result = await executeEvmPQDualSignTransaction({
      sdk: sdk as never,
      connectId: 'PR2-USB-1',
      deviceId: 'device-1',
      expectedOwnerAddress: OWNER,
      encodedTx: {
        from: OWNER,
        to: OWNER,
        value: '0x1',
        data: '0x',
      },
      settings: { rpcUrl: PQ_DEMO_DEFAULT_RPC_URL },
      deviceCommonParams: { passphraseState: 'state-1' },
    });

    expect(callOrder).toEqual([
      'sdk:evmGetAddress',
      'deploy:LeanSphincs',
      'sdk:evmPQCreateSession',
      'deploy:MockUSDC',
      'deploy:LeanAccount',
      'mint:MockUSDC',
      'sdk:evmPQSignTransfer',
      `eth_call:${expectedAccount}`,
    ]);
    expect(sdk.evmPQCreateSession).toHaveBeenCalledWith(
      'PR2-USB-1',
      'device-1',
      expect.objectContaining({
        expectedAddress: OWNER,
        chainId: 31_337,
        account: expectedAccount,
        token: expectedToken,
        passphraseState: 'state-1',
      }),
    );
    // Must not forward passphraseState to evmPQSignTransfer.
    expect(sdk.evmPQSignTransfer).toHaveBeenCalledWith(
      'PR2-USB-1',
      'device-1',
      {
        path: "m/44'/60'/0'/0/0",
        expectedAddress: OWNER,
        chainId: 31_337,
        account: expectedAccount,
        token: expectedToken,
        sessionId: SESSION_ID,
        recipient: OWNER,
        amount: 1_000_000,
        accountNonce: 0,
        nonce: ownerEoaNonce,
        gasLimit: PQ_DEMO_GAS_LIMIT,
        maxGasFee: PQ_DEMO_MAX_FEE_PER_GAS,
        maxPriorityFee: PQ_DEMO_MAX_PRIORITY_FEE_PER_GAS,
      },
    );
    expect(sdk.cancel).not.toHaveBeenCalled();

    const parsed = ethers.utils.parseTransaction(result.rawTx);
    expect(parsed.hash).toBe(result.txid);
    expect(parsed.from?.toLowerCase()).toBe(OWNER.toLowerCase());
    expect(parsed.to?.toLowerCase()).toBe(expectedAccount.toLowerCase());
    expect(parsed.nonce).toBe(ownerEoaNonce);
    expect(parsed.gasLimit.toNumber()).toBe(PQ_DEMO_GAS_LIMIT);
  });

  test('cancels SDK session and never retries when evmPQSignTransfer is cancelled', async () => {
    const externalUrl = 'http://127.0.0.1:8787';
    const token = ethers.utils.getAddress(`0x${'44'.repeat(20)}`);
    const account = ethers.utils.getAddress(`0x${'55'.repeat(20)}`);
    const verifier = ethers.utils.getAddress(`0x${'66'.repeat(20)}`);

    const axiosPostSpy = jest
      .spyOn(axios, 'post')
      .mockResolvedValueOnce({
        data: { token, account, verifier },
      })
      .mockResolvedValueOnce({
        data: { ok: true },
      });

    const realKeccak256 = ethers.utils.keccak256;
    jest
      .spyOn(ethers.utils, 'keccak256')
      .mockImplementation((data: ethers.utils.BytesLike) => {
        if (data === '0x7665726966696572') {
          return PQ_DEMO_LEANSPHINCS_RUNTIME_CODEHASH;
        }
        return realKeccak256(data);
      });

    jest.spyOn(ethers.providers, 'JsonRpcProvider').mockImplementation(
      () =>
        ({
          getNetwork: jest.fn().mockResolvedValue({ chainId: 31_337 }),
          getCode: jest.fn(async (addr: string) =>
            addr.toLowerCase() === verifier.toLowerCase()
              ? '0x7665726966696572'
              : '0x6000',
          ),
          getBalance: jest.fn().mockResolvedValue(ethers.utils.parseEther('1')),
          getTransactionCount: jest.fn().mockResolvedValue(2),
        }) as never,
    );

    jest.spyOn(ethers, 'Contract').mockImplementation((addr: string) => {
      if (addr.toLowerCase() === token.toLowerCase()) {
        return {
          balanceOf: jest
            .fn()
            .mockResolvedValue(ethers.BigNumber.from(1_000_000)),
        } as never;
      }
      return {
        owner: jest.fn().mockResolvedValue(OWNER),
        verifier: jest.fn().mockResolvedValue(verifier),
        publicKey: jest.fn().mockResolvedValue(PUBLIC_KEY),
        nonce: jest.fn().mockResolvedValue(ethers.BigNumber.from(0)),
      } as never;
    });

    const sdk = {
      evmGetAddress: jest.fn().mockResolvedValue({
        success: true,
        payload: { address: OWNER },
      }),
      evmPQCreateSession: jest.fn().mockResolvedValue({
        success: true,
        payload: {
          sessionId: SESSION_ID,
          publicKey: PUBLIC_KEY,
          owner: OWNER,
          algorithm: PQ_DEMO_ALGORITHM,
        },
      }),
      evmPQSignTransfer: jest.fn().mockResolvedValue({
        success: false,
        payload: {
          code: HardwareErrorCode.ActionCancelled,
          error: 'Cancelled',
        },
      }),
      cancel: jest.fn(),
    };

    await expect(
      executeEvmPQDualSignTransaction({
        sdk: sdk as never,
        connectId: 'PR2-USB-2',
        deviceId: 'device-2',
        expectedOwnerAddress: OWNER,
        encodedTx: { from: OWNER, to: OWNER, value: '0x0', data: '0x' },
        settings: { externalDeployerUrl: externalUrl },
      }),
    ).rejects.toThrow();

    expect(sdk.evmPQSignTransfer).toHaveBeenCalledTimes(1);
    expect(sdk.cancel).toHaveBeenCalledWith('PR2-USB-2');
    expect(axiosPostSpy).toHaveBeenNthCalledWith(
      1,
      `${externalUrl}/prepare`,
      expect.objectContaining({ owner: OWNER, chainId: 31_337 }),
    );
    expect(axiosPostSpy).toHaveBeenNthCalledWith(
      2,
      `${externalUrl}/deploy`,
      expect.objectContaining({
        owner: OWNER,
        publicKey: PUBLIC_KEY,
        account,
        token,
        sessionId: SESSION_ID,
      }),
    );
  });
});
