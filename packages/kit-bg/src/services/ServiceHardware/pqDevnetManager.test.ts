/* oxlint-disable @cspell/spellchecker */
import { HardwareErrorCode } from '@onekeyfe/hd-shared';
import axios from 'axios';

import {
  buildHardwareEvmTransaction,
  buildSignedTxFromSignatureEvm,
} from '@onekeyhq/core/src/chains/evm/sdkEvm';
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
  computePQInnerDigest,
  computePQTokenTransferData,
  computePQUnsignedEip1559Hash,
  predictCreateAddress,
} from '@onekeyhq/core/src/chains/evm/sdkEvm/pqDemo';
import { PQ_DEMO_LEANSPHINCS_RUNTIME_CODEHASH } from '@onekeyhq/core/src/chains/evm/sdkEvm/pqDemoArtifacts';
import * as pqDemoSharedConfig from '@onekeyhq/shared/src/config/pqDemo';

import {
  assertPQDistinctNonZeroAddresses,
  deployAndVerifyPQContracts,
  executeEvmPQDualSignTransaction,
  preparePQDeploymentPlan,
  prepareSepoliaPQAccount,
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

  test('checks the Sepolia account on chain before funding and rejects an owner mismatch', async () => {
    const preset = pqDemoSharedConfig.getPqDemoPresetDeployment(11_155_111);
    const account = `0x${'88'.repeat(20)}`;
    const balance = ethers.utils.parseEther('0.001');
    jest.spyOn(ethers.providers, 'JsonRpcProvider').mockImplementation(
      () =>
        ({
          getNetwork: async () => ({ chainId: 11_155_111 }),
          getCode: async () => '0x1234',
          getBalance: async () => balance,
        }) as never,
    );
    const hash = ethers.utils.keccak256;
    jest
      .spyOn(ethers.utils, 'keccak256')
      .mockImplementation((data) =>
        data === '0x1234' ? PQ_DEMO_LEANSPHINCS_RUNTIME_CODEHASH : hash(data),
      );
    jest.spyOn(ethers, 'Contract').mockImplementation(
      () =>
        ({
          owner: async () => OWNER,
          verifier: async () => preset?.verifierAddress,
          relayer: async () => preset?.relayerAddress,
        }) as never,
    );
    await expect(
      prepareSepoliaPQAccount({ owner: OWNER, accountAddress: account }),
    ).resolves.toEqual({ account, balance });
    await expect(
      prepareSepoliaPQAccount({
        owner: `0x${'99'.repeat(20)}`,
        accountAddress: account,
      }),
    ).rejects.toThrow('verification failed');
    expect(jest.mocked(axios).post.mock.calls).toHaveLength(0);
  });

  test('keeps the Sepolia session key while a prior owner transaction is pending', async () => {
    const account = `0x${'88'.repeat(20)}`;
    const chainId = 11_155_111;
    jest.spyOn(ethers.providers, 'JsonRpcProvider').mockImplementation(
      () =>
        ({
          getNetwork: async () => ({ chainId }),
          getCode: async () => '0x1234',
          getTransactionCount: async (_owner: string, tag: string) =>
            tag === 'pending' ? 8 : 7,
        }) as never,
    );
    jest
      .spyOn(ethers, 'Contract')
      .mockImplementation(
        () => ({ nonce: async () => ethers.BigNumber.from(1) }) as never,
      );
    const settings = {
      protocolMode: 'pq_digest' as const,
      deploymentsByChainId: { '11155111': { accountAddress: account } },
    };
    const plan = await preparePQDeploymentPlan({
      owner: OWNER,
      chainId,
      transferKind: 'native',
      settings,
    });
    await expect(
      deployAndVerifyPQContracts({
        plan,
        settings,
        sessionId: SESSION_ID,
        publicKey: PUBLIC_KEY,
      }),
    ).rejects.toThrow('pending Sepolia transaction');
    expect(jest.mocked(axios).post.mock.calls).toHaveLength(0);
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
      settings: {
        rpcUrl: PQ_DEMO_DEFAULT_RPC_URL,
        protocolMode: 'legacy_transfer',
      },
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
        settings: {
          externalDeployerUrl: externalUrl,
          protocolMode: 'legacy_transfer',
        },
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

  test('supports persistent LeanAccount on Sepolia 11155111 with coin-type 1 path, uint256 amount, and local relayer setSessionPublicKey', async () => {
    const relayerKey =
      '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6';
    const relayerWallet = new ethers.Wallet(relayerKey);
    const verifier = ethers.utils.getAddress(`0x${'66'.repeat(20)}`);
    const token = ethers.utils.getAddress(`0x${'77'.repeat(20)}`);
    const persistentAccount = ethers.utils.getAddress(`0x${'88'.repeat(20)}`);
    const recipient = ethers.utils.getAddress(`0x${'99'.repeat(20)}`);
    const largeAmount = '25000000000000000000'; // 25e18 (> uint64 max)
    const ownerEoaNonce = 11;
    const persistentNonce = 3;
    const callOrder: string[] = [];

    const realKeccak256 = ethers.utils.keccak256;
    jest
      .spyOn(ethers.utils, 'keccak256')
      .mockImplementation((data: ethers.utils.BytesLike) => {
        if (data === '0x7665726966696572') {
          return PQ_DEMO_LEANSPHINCS_RUNTIME_CODEHASH;
        }
        return realKeccak256(data);
      });

    jest.spyOn(ethers.providers, 'JsonRpcProvider').mockImplementation(() => {
      const provider = {
        getNetwork: jest.fn().mockResolvedValue({ chainId: 11_155_111 }),
        getBalance: jest.fn().mockResolvedValue(ethers.utils.parseEther('1')),
        getTransactionCount: jest.fn(async (addr: string) =>
          addr.toLowerCase() === relayerWallet.address.toLowerCase()
            ? 4
            : ownerEoaNonce,
        ),
        getCode: jest.fn(async (addr: string) =>
          addr.toLowerCase() === verifier.toLowerCase()
            ? '0x7665726966696572'
            : '0x6000',
        ),
        getFeeData: jest.fn().mockResolvedValue({
          maxFeePerGas: ethers.BigNumber.from('3000000000'),
          maxPriorityFeePerGas: ethers.BigNumber.from('500000000'),
          lastBaseFeePerGas: ethers.BigNumber.from('1200000000'),
        }),
        call: jest.fn(async () => '0x'),
        resolveName: jest.fn(async (n: string) => n),
      };
      return provider as never;
    });

    jest.spyOn(ethers, 'Wallet').mockImplementation((() => ({
      address: relayerWallet.address,
      getBalance: jest.fn().mockResolvedValue(ethers.utils.parseEther('0.5')),
    })) as never);

    let onchainPublicKey = '0x';
    jest.spyOn(ethers, 'Contract').mockImplementation((addr: string) => {
      if (addr.toLowerCase() === token.toLowerCase()) {
        return {
          balanceOf: jest
            .fn()
            .mockResolvedValue(ethers.BigNumber.from(largeAmount)),
        } as never;
      }
      return {
        owner: jest.fn().mockResolvedValue(OWNER),
        verifier: jest.fn().mockResolvedValue(verifier),
        relayer: jest.fn().mockResolvedValue(relayerWallet.address),
        publicKey: jest.fn(async () => onchainPublicKey),
        nonce: jest
          .fn()
          .mockResolvedValue(ethers.BigNumber.from(persistentNonce)),
        setSessionPublicKey: jest.fn(async (pk: string) => {
          callOrder.push('tx:setSessionPublicKey');
          onchainPublicKey = pk;
          return { wait: jest.fn().mockResolvedValue({ status: 1 }) };
        }),
      } as never;
    });

    const sdk = {
      evmGetAddress: jest.fn(async () => ({
        success: true,
        payload: { address: OWNER },
      })),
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
        const transferData = computePQTokenTransferData({
          recipient,
          amount: largeAmount,
        });
        const executeData = computePQAccountExecuteData({
          token,
          transferData,
          pqSignature: PQ_SIGNATURE,
        });
        const unsignedTx = buildPQUnsignedEip1559Tx({
          chainId: 11_155_111,
          account: persistentAccount,
          nonce: ownerEoaNonce,
          executeData,
          gasLimit: PQ_DEMO_GAS_LIMIT,
          maxFeePerGas: '3000000000',
          maxPriorityFeePerGas: '500000000',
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
      connectId: 'PR2-SEP',
      deviceId: 'dev-sep',
      expectedOwnerAddress: OWNER,
      accountPath: "m/44'/60'/0'/0/0",
      chainId: 11_155_111,
      tokenAddress: token,
      recipientAddress: recipient,
      amount: largeAmount,
      encodedTx: { from: OWNER, to: token, value: '0x0', data: '0x' },
      settings: {
        protocolMode: 'legacy_transfer',
        deployerPrivateKey: relayerKey,
        deploymentsByChainId: {
          '11155111': {
            rpcUrl: 'https://sepolia.example.rpc',
            verifierAddress: verifier,
            tokenAddress: token,
            accountAddress: persistentAccount,
          },
        },
      },
    });

    expect(callOrder).toEqual([
      'sdk:evmPQCreateSession',
      'tx:setSessionPublicKey',
      'sdk:evmPQSignTransfer',
    ]);
    // Sepolia (11155111) uses SLIP-44 coin type 1' automatically.
    expect(sdk.evmGetAddress).toHaveBeenCalledWith(
      'PR2-SEP',
      'dev-sep',
      expect.objectContaining({ path: "m/44'/1'/0'/0/0", chainId: 11_155_111 }),
    );
    expect(sdk.evmPQSignTransfer).toHaveBeenCalledWith(
      'PR2-SEP',
      'dev-sep',
      expect.objectContaining({
        path: "m/44'/1'/0'/0/0",
        chainId: 11_155_111,
        recipient,
        amount: largeAmount,
        accountNonce: persistentNonce,
        nonce: ownerEoaNonce,
      }),
    );
    expect(result.rawTx).toMatch(/^0x02/);
  });

  test('never defaults to Anvil #0 key on public chains when relayer key is missing', async () => {
    jest.spyOn(ethers.providers, 'JsonRpcProvider').mockImplementation(
      () =>
        ({
          getNetwork: jest.fn().mockResolvedValue({ chainId: 1 }),
        }) as never,
    );

    await expect(
      executeEvmPQDualSignTransaction({
        sdk: {
          evmGetAddress: jest.fn().mockResolvedValue({
            success: true,
            payload: { address: OWNER },
          }),
        } as never,
        connectId: 'PR2-MAIN',
        deviceId: 'dev-main',
        expectedOwnerAddress: OWNER,
        chainId: 1,
        encodedTx: { from: OWNER, to: OWNER, value: '0x0', data: '0x' },
        settings: {
          deployerPrivateKey: '',
          deploymentsByChainId: {
            '1': { rpcUrl: 'https://mainnet.example.rpc' },
          },
        },
      }),
    ).rejects.toThrow('No Local Relayer private key configured');
  });

  test('pq_digest mode (20140/20141) supports persistent LeanAccount ERC-20 transfer on Sepolia without SLIP-44 path rewrite', async () => {
    const relayerKey =
      '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6';
    const relayerWallet = new ethers.Wallet(relayerKey);
    const verifier = ethers.utils.getAddress(`0x${'66'.repeat(20)}`);
    const token = ethers.utils.getAddress(`0x${'77'.repeat(20)}`);
    const persistentAccount = ethers.utils.getAddress(`0x${'88'.repeat(20)}`);
    const recipient = ethers.utils.getAddress(`0x${'99'.repeat(20)}`);
    const transferAmount = '25000000000000000000';
    const ownerEoaNonce = 12;
    const persistentNonce = 4;
    const callOrder: string[] = [];

    const expectedDigest = computePQInnerDigest({
      chainId: 11_155_111,
      account: persistentAccount,
      token,
      recipient,
      amount: transferAmount,
      accountNonce: persistentNonce,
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

    jest.spyOn(ethers.providers, 'JsonRpcProvider').mockImplementation(() => {
      const provider = {
        getNetwork: jest.fn().mockResolvedValue({ chainId: 11_155_111 }),
        getBalance: jest.fn().mockResolvedValue(ethers.utils.parseEther('1')),
        getTransactionCount: jest.fn(async (addr: string) =>
          addr.toLowerCase() === relayerWallet.address.toLowerCase()
            ? 5
            : ownerEoaNonce,
        ),
        getCode: jest.fn(async (addr: string) =>
          addr.toLowerCase() === verifier.toLowerCase()
            ? '0x7665726966696572'
            : '0x6000',
        ),
        getFeeData: jest.fn().mockResolvedValue({
          maxFeePerGas: ethers.BigNumber.from('3000000000'),
          maxPriorityFeePerGas: ethers.BigNumber.from('500000000'),
          lastBaseFeePerGas: ethers.BigNumber.from('1200000000'),
        }),
        call: jest.fn(async () => {
          callOrder.push('eth_call');
          return '0x';
        }),
        resolveName: jest.fn(async (n: string) => n),
      };
      return provider as never;
    });

    jest.spyOn(ethers, 'Wallet').mockImplementation((() => ({
      address: relayerWallet.address,
      getBalance: jest.fn().mockResolvedValue(ethers.utils.parseEther('0.5')),
    })) as never);

    let onchainPublicKey = '0x';
    jest.spyOn(ethers, 'Contract').mockImplementation((addr: string) => {
      if (addr.toLowerCase() === token.toLowerCase()) {
        return {
          balanceOf: jest
            .fn()
            .mockResolvedValue(ethers.BigNumber.from(transferAmount)),
        } as never;
      }
      return {
        owner: jest.fn().mockResolvedValue(OWNER),
        verifier: jest.fn().mockResolvedValue(verifier),
        relayer: jest.fn().mockResolvedValue(relayerWallet.address),
        publicKey: jest.fn(async () => onchainPublicKey),
        nonce: jest
          .fn()
          .mockResolvedValue(ethers.BigNumber.from(persistentNonce)),
        setSessionPublicKey: jest.fn(async (pk: string) => {
          callOrder.push('tx:setSessionPublicKey');
          onchainPublicKey = pk;
          return { wait: jest.fn().mockResolvedValue({ status: 1 }) };
        }),
      } as never;
    });

    const sdk = {
      evmGetAddress: jest.fn(async () => ({
        success: true,
        payload: { address: OWNER },
      })),
      pqGetPublicKey: jest.fn(async () => {
        callOrder.push('sdk:pqGetPublicKey');
        return {
          success: true,
          payload: {
            sessionId: SESSION_ID,
            publicKey: PUBLIC_KEY,
            algorithm: PQ_DEMO_ALGORITHM,
          },
        };
      }),
      pqSignDigest: jest.fn(async () => {
        callOrder.push('sdk:pqSignDigest');
        return {
          success: true,
          payload: {
            sessionId: SESSION_ID,
            signature: PQ_SIGNATURE,
            algorithm: PQ_DEMO_ALGORITHM,
          },
        };
      }),
      evmSignTransaction: jest.fn(async (_c: string, _d: string, req: any) => {
        callOrder.push('sdk:evmSignTransaction');
        const { unsignedTx } = buildHardwareEvmTransaction({
          ...req.transaction,
          chainId: 11_155_111,
        });
        const hash = computePQUnsignedEip1559Hash(unsignedTx);
        // eslint-disable-next-line no-underscore-dangle
        const sig = OWNER_WALLET._signingKey().signDigest(hash);
        return {
          success: true,
          payload: {
            v: sig.recoveryParam === 0 ? '0x0' : '0x1',
            r: sig.r,
            s: sig.s,
          },
        };
      }),
      cancel: jest.fn(),
    };

    const result = await executeEvmPQDualSignTransaction({
      sdk: sdk as never,
      connectId: 'PR2-DIGEST-SEP',
      deviceId: 'dev-sep-20140',
      expectedOwnerAddress: OWNER,
      accountPath: "m/44'/60'/0'/0/0",
      chainId: 11_155_111,
      tokenAddress: token,
      recipientAddress: recipient,
      amount: transferAmount,
      encodedTx: { from: OWNER, to: token, value: '0x0', data: '0x' },
      settings: {
        protocolMode: 'pq_digest',
        deployerPrivateKey: relayerKey,
        deploymentsByChainId: {
          '11155111': {
            rpcUrl: 'https://sepolia.example.rpc',
            verifierAddress: verifier,
            tokenAddress: token,
            accountAddress: persistentAccount,
          },
        },
      },
      deviceCommonParams: { passphraseState: 'ps-digest' },
    });

    expect(callOrder).toEqual([
      'sdk:pqGetPublicKey',
      'tx:setSessionPublicKey',
      'sdk:pqSignDigest',
      'eth_call',
      'sdk:evmSignTransaction',
    ]);
    expect(sdk.evmGetAddress).toHaveBeenCalledWith(
      'PR2-DIGEST-SEP',
      'dev-sep-20140',
      expect.objectContaining({
        path: "m/44'/60'/0'/0/0",
        chainId: 11_155_111,
      }),
    );
    expect(sdk.pqSignDigest).toHaveBeenCalledWith(
      'PR2-DIGEST-SEP',
      'dev-sep-20140',
      {
        sessionId: SESSION_ID,
        digest: expectedDigest,
        passphraseState: 'ps-digest',
      },
    );
    expect(sdk.evmSignTransaction).toHaveBeenCalledWith(
      'PR2-DIGEST-SEP',
      'dev-sep-20140',
      expect.objectContaining({
        path: "m/44'/60'/0'/0/0",
        passphraseState: 'ps-digest',
        transaction: expect.objectContaining({
          to: persistentAccount,
          value: '0x0',
          chainId: 11_155_111,
        }),
      }),
    );
    const parsed = ethers.utils.parseTransaction(result.rawTx);
    expect(parsed.from?.toLowerCase()).toBe(OWNER.toLowerCase());
    expect(parsed.to?.toLowerCase()).toBe(persistentAccount.toLowerCase());
  });

  test('pq_digest mode (20140/20141) supports native ETH transfer without token contract deployment', async () => {
    const relayerKey =
      '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6';
    const relayerWallet = new ethers.Wallet(relayerKey);
    const verifier = ethers.utils.getAddress(`0x${'66'.repeat(20)}`);
    const persistentAccount = ethers.utils.getAddress(`0x${'88'.repeat(20)}`);
    const recipient = ethers.utils.getAddress(`0x${'99'.repeat(20)}`);
    const ethValue = '1000000000000000';
    const expectedDigest = computePQInnerDigest({
      chainId: 1,
      account: persistentAccount,
      to: recipient,
      value: ethValue,
      data: '0x',
      accountNonce: 1,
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

    jest.spyOn(ethers.providers, 'JsonRpcProvider').mockImplementation(() => {
      const provider = {
        getNetwork: jest.fn().mockResolvedValue({ chainId: 1 }),
        getBalance: jest.fn().mockResolvedValue(ethers.utils.parseEther('1')),
        getTransactionCount: jest.fn(async (addr: string) =>
          addr.toLowerCase() === relayerWallet.address.toLowerCase() ? 0 : 9,
        ),
        getCode: jest.fn(async (addr: string) =>
          addr.toLowerCase() === verifier.toLowerCase()
            ? '0x7665726966696572'
            : '0x6000',
        ),
        getFeeData: jest.fn().mockResolvedValue({
          maxFeePerGas: ethers.BigNumber.from('3000000000'),
          maxPriorityFeePerGas: ethers.BigNumber.from('500000000'),
          lastBaseFeePerGas: ethers.BigNumber.from('1200000000'),
        }),
        call: jest.fn().mockResolvedValue('0x'),
        resolveName: jest.fn(async (n: string) => n),
      };
      return provider as never;
    });

    jest.spyOn(ethers, 'Wallet').mockImplementation((() => ({
      address: relayerWallet.address,
      getBalance: jest.fn().mockResolvedValue(ethers.utils.parseEther('1')),
    })) as never);

    let onchainPublicKey = '0x';
    jest.spyOn(ethers, 'Contract').mockImplementation(
      () =>
        ({
          owner: jest.fn().mockResolvedValue(OWNER),
          verifier: jest.fn().mockResolvedValue(verifier),
          relayer: jest.fn().mockResolvedValue(relayerWallet.address),
          publicKey: jest.fn(async () => onchainPublicKey),
          nonce: jest.fn().mockResolvedValue(ethers.BigNumber.from(1)),
          setSessionPublicKey: jest.fn(async (pk: string) => {
            onchainPublicKey = pk;
            return { wait: jest.fn().mockResolvedValue({ status: 1 }) };
          }),
        }) as never,
    );

    const sdk = {
      evmGetAddress: jest.fn().mockResolvedValue({
        success: true,
        payload: { address: OWNER },
      }),
      pqGetPublicKey: jest.fn().mockResolvedValue({
        success: true,
        payload: {
          sessionId: SESSION_ID,
          publicKey: PUBLIC_KEY,
          algorithm: PQ_DEMO_ALGORITHM,
        },
      }),
      pqSignDigest: jest.fn().mockResolvedValue({
        success: true,
        payload: {
          sessionId: SESSION_ID,
          signature: PQ_SIGNATURE,
          algorithm: PQ_DEMO_ALGORITHM,
        },
      }),
      evmSignTransaction: jest.fn(async (_c: string, _d: string, req: any) => {
        const { unsignedTx } = buildHardwareEvmTransaction({
          ...req.transaction,
          chainId: 1,
        });
        const hash = computePQUnsignedEip1559Hash(unsignedTx);
        // eslint-disable-next-line no-underscore-dangle
        const sig = OWNER_WALLET._signingKey().signDigest(hash);
        const signed = buildSignedTxFromSignatureEvm({
          tx: unsignedTx,
          signature: {
            v: sig.recoveryParam === 0 ? '0x0' : '0x1',
            r: sig.r,
            s: sig.s,
          },
        });
        expect(signed.rawTx).toMatch(/^0x02/);
        return {
          success: true,
          payload: {
            v: sig.recoveryParam === 0 ? '0x0' : '0x1',
            r: sig.r,
            s: sig.s,
          },
        };
      }),
      cancel: jest.fn(),
    };

    const result = await executeEvmPQDualSignTransaction({
      sdk: sdk as never,
      connectId: 'PR2-NATIVE-1',
      deviceId: 'dev-native-1',
      expectedOwnerAddress: OWNER,
      chainId: 1,
      isNativeTransfer: true,
      recipientAddress: recipient,
      amount: ethValue,
      encodedTx: { from: OWNER, to: recipient, value: ethValue, data: '0x' },
      settings: {
        protocolMode: 'pq_digest',
        deployerPrivateKey: relayerKey,
        deploymentsByChainId: {
          '1': {
            rpcUrl: 'https://mainnet.example.rpc',
            verifierAddress: verifier,
            accountAddress: persistentAccount,
          },
        },
      },
    });

    expect(sdk.pqSignDigest).toHaveBeenCalledWith(
      'PR2-NATIVE-1',
      'dev-native-1',
      {
        sessionId: SESSION_ID,
        digest: expectedDigest,
      },
    );
    const outerEncoded = result.encodedTx as { data?: string; value?: string };
    expect(outerEncoded.data).toBe(
      computePQAccountExecuteData({
        to: recipient,
        value: ethValue,
        data: '0x',
        pqSignature: PQ_SIGNATURE,
      }),
    );
    expect(outerEncoded.value).toBe('0');
  });

  test('estimates dynamic gas capped safely under EIP-7825 and queries eth_maxPriorityFeePerGas for Sepolia deployments', async () => {
    const savedSepoliaPreset =
      pqDemoSharedConfig.PQ_DEMO_PRESET_DEPLOYMENTS[11_155_111];
    delete pqDemoSharedConfig.PQ_DEMO_PRESET_DEPLOYMENTS[11_155_111];
    try {
      const relayerWallet = ethers.Wallet.createRandom();
      const verifier = ethers.utils.getAddress(`0x${'71'.repeat(20)}`);
      const token = ethers.utils.getAddress(`0x${'72'.repeat(20)}`);
      const account = ethers.utils.getAddress(`0x${'73'.repeat(20)}`);

      type IMockOverrides = {
        gasLimit: ethers.BigNumber;
        maxPriorityFeePerGas?: ethers.BigNumber;
      };
      const sentVerifierTxs: IMockOverrides[] = [];
      const deployedMockUsdcOverrides: IMockOverrides[] = [];
      const deployedLeanAccountOverrides: IMockOverrides[] = [];
      const mintOverrides: IMockOverrides[] = [];

      const mockEstimateGas = jest.fn(async (tx: { data?: string }) => {
        const dataHex = String(tx.data || '');
        if (dataHex.startsWith('0x34600e57')) {
          // Reproduce live Sepolia EIP-8037 estimate (16,350,371) near 2^24 cap.
          return ethers.BigNumber.from('16350371');
        }
        if (dataHex === '0xmock-usdc-deploy') {
          return ethers.BigNumber.from('2908437');
        }
        if (dataHex === '0xlean-account-deploy') {
          return ethers.BigNumber.from('6522887');
        }
        return ethers.BigNumber.from('241251');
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

      let verifierDeployed = false;
      jest.spyOn(ethers.providers, 'JsonRpcProvider').mockImplementation(
        () =>
          ({
            getNetwork: jest.fn().mockResolvedValue({ chainId: 11_155_111 }),
            getBalance: jest
              .fn()
              .mockResolvedValue(ethers.utils.parseEther('1')),
            getTransactionCount: jest.fn().mockResolvedValue(0),
            getCode: jest.fn(async (addr: string) =>
              verifierDeployed && addr.toLowerCase() === verifier.toLowerCase()
                ? '0x7665726966696572'
                : '0x',
            ),
            getFeeData: jest.fn().mockResolvedValue({
              lastBaseFeePerGas: ethers.BigNumber.from('2000000'),
              maxFeePerGas: ethers.BigNumber.from('1504000000'),
              maxPriorityFeePerGas: ethers.BigNumber.from('1500000000'),
            }),
            send: jest.fn(async (method: string) => {
              if (method === 'eth_maxPriorityFeePerGas') {
                return '0x2';
              }
              return '0x0';
            }),
            estimateGas: mockEstimateGas,
            call: jest.fn().mockResolvedValue('0x'),
            resolveName: jest.fn(async (n: string) => n),
          }) as never,
      );

      jest.spyOn(ethers, 'Wallet').mockImplementation((() => ({
        address: relayerWallet.address,
        getBalance: jest
          .fn()
          .mockResolvedValue(ethers.utils.parseEther('0.045')),
        sendTransaction: jest.fn(async (txReq: IMockOverrides) => {
          sentVerifierTxs.push(txReq);
          verifierDeployed = true;
          return {
            wait: jest.fn().mockResolvedValue({
              status: 1,
              contractAddress: verifier,
            }),
          };
        }),
      })) as never);

      let cfIndex = 0;
      jest.spyOn(ethers, 'ContractFactory').mockImplementation(() => {
        cfIndex += 1;
        const isUsdc = cfIndex === 1;
        return {
          getDeployTransaction: jest.fn(() => ({
            data: isUsdc ? '0xmock-usdc-deploy' : '0xlean-account-deploy',
          })),
          deploy: jest.fn(async (...args: unknown[]) => {
            const overrides = args[args.length - 1] as IMockOverrides;
            if (isUsdc) {
              deployedMockUsdcOverrides.push(overrides);
              return {
                address: token,
                deployed: jest.fn().mockResolvedValue(undefined),
              };
            }
            deployedLeanAccountOverrides.push(overrides);
            return {
              address: account,
              deployed: jest.fn().mockResolvedValue(undefined),
            };
          }),
        } as never;
      });

      jest.spyOn(ethers, 'Contract').mockImplementation(
        () =>
          ({
            balanceOf: jest.fn().mockResolvedValue(ethers.BigNumber.from('0')),
            populateTransaction: {
              mint: jest.fn(async () => ({
                to: token,
                data: '0x40c10f19',
              })),
            },
            mint: jest.fn(
              async (_to: string, _amt: unknown, overrides: IMockOverrides) => {
                mintOverrides.push(overrides);
                return { wait: jest.fn().mockResolvedValue({ status: 1 }) };
              },
            ),
          }) as never,
      );

      const { prepareDevnetEnvironment } = await import('./pqDevnetManager');
      await prepareDevnetEnvironment({
        chainId: 11_155_111,
        rpcUrl: 'https://sepolia.dynamic-gas.test',
        ownerAddress: OWNER,
        deployAccount: true,
        settings: {
          deployerPrivateKey: relayerWallet.privateKey,
        },
      });

      expect(sentVerifierTxs[0].gasLimit.toNumber()).toBe(16_600_000);
      expect(sentVerifierTxs[0].maxPriorityFeePerGas?.toString()).toBe(
        '50000000',
      );
      expect(deployedMockUsdcOverrides[0].gasLimit.toNumber()).toBe(3_490_124);
      expect(deployedLeanAccountOverrides[0].gasLimit.toNumber()).toBe(
        7_827_464,
      );
      expect(mintOverrides[0].gasLimit.toNumber()).toBe(301_563);
    } finally {
      pqDemoSharedConfig.PQ_DEMO_PRESET_DEPLOYMENTS[11_155_111] =
        savedSepoliaPreset;
    }
  });

  test('serializes, parses, and validates QA preset payloads', () => {
    const { parsePqDemoQaPreset, serializePqDemoQaPreset } = pqDemoSharedConfig;
    const relayerKey = ethers.Wallet.createRandom().privateKey;
    const verifier = ethers.utils.getAddress(`0x${'11'.repeat(20)}`);
    const token = ethers.utils.getAddress(`0x${'22'.repeat(20)}`);
    const account = ethers.utils.getAddress(`0x${'33'.repeat(20)}`);

    const json = serializePqDemoQaPreset({
      version: 1,
      chainId: 11_155_111,
      rpcUrl: ' https://ethereum-sepolia-rpc.publicnode.com ',
      verifierAddress: verifier,
      tokenAddress: token,
      accountAddress: account,
      deployerPrivateKey: relayerKey,
    });
    const parsed = parsePqDemoQaPreset(json);
    expect(parsed).toEqual({
      version: 1,
      chainId: 11_155_111,
      rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
      verifierAddress: verifier,
      tokenAddress: token,
      accountAddress: account,
      deployerPrivateKey: relayerKey,
      externalDeployerUrl: undefined,
    });

    expect(() => parsePqDemoQaPreset('not json')).toThrow('Invalid QA preset');
    expect(() =>
      parsePqDemoQaPreset(
        JSON.stringify({ chainId: 11_155_111, tokenAddress: '0x123' }),
      ),
    ).toThrow('Invalid QA preset tokenAddress');
  });

  test('resolves built-in Sepolia verifier, MockUSDC, and hosted relayer presets without manual step 2 deployment', async () => {
    const { resolvePQDemoConfig } = await import('./pqDevnetManager');
    const resolved = resolvePQDemoConfig(undefined, { chainId: 11_155_111 });
    expect(resolved.chainId).toBe(11_155_111);
    expect(resolved.rpcUrl).toBe('https://ethereum-sepolia-rpc.publicnode.com');
    expect(resolved.verifierOverride).toBe(
      '0x148E83a2bEcB93e9ef288e7336b990593a9B722a',
    );
    expect(resolved.tokenOverride).toBe(
      '0x03861b4891577B184fd1595ABa05f5Ba92fd6FFb',
    );
    expect(resolved.accountOverride).toBe('');
    expect(resolved.deployerPrivateKey).toBe('');
    expect(resolved.externalDeployerUrl).toBe(
      'https://pro2-pq-relayer.onekey-pro2-pq.workers.dev',
    );

    const localOverride = resolvePQDemoConfig(
      { deployerPrivateKey: `0x${'12'.repeat(32)}` },
      { chainId: 11_155_111 },
    );
    expect(localOverride.externalDeployerUrl).toBe('');
  });

  test('recognizes Mock USD Coin name with space and mints to zero-balance LeanAccount without throwing', async () => {
    const relayerWallet = ethers.Wallet.createRandom();
    const verifier = ethers.utils.getAddress(`0x${'71'.repeat(20)}`);
    const token = ethers.utils.getAddress(`0x${'72'.repeat(20)}`);
    const account = ethers.utils.getAddress(`0x${'73'.repeat(20)}`);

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
          getNetwork: jest.fn().mockResolvedValue({ chainId: 11_155_111 }),
          getBalance: jest.fn().mockResolvedValue(ethers.utils.parseEther('1')),
          getTransactionCount: jest.fn().mockResolvedValue(0),
          getCode: jest.fn(async (addr: string) => {
            if (addr.toLowerCase() === verifier.toLowerCase()) {
              return '0x7665726966696572';
            }
            if (
              addr.toLowerCase() === token.toLowerCase() ||
              addr.toLowerCase() === account.toLowerCase()
            ) {
              return '0x6080';
            }
            return '0x';
          }),
          getFeeData: jest.fn().mockResolvedValue({
            lastBaseFeePerGas: ethers.BigNumber.from('2000000'),
            maxFeePerGas: ethers.BigNumber.from('54000000'),
            maxPriorityFeePerGas: ethers.BigNumber.from('50000000'),
          }),
          send: jest.fn(async (method: string) => {
            if (method === 'eth_maxPriorityFeePerGas') {
              return '0x2faf080';
            }
            return '0x0';
          }),
          estimateGas: jest
            .fn()
            .mockResolvedValue(ethers.BigNumber.from('80000')),
          call: jest.fn().mockResolvedValue('0x'),
          resolveName: jest.fn(async (n: string) => n),
        }) as never,
    );

    jest.spyOn(ethers, 'Wallet').mockImplementation((() => ({
      address: relayerWallet.address,
    })) as never);

    jest.spyOn(ethers, 'Contract').mockImplementation(((address: string) => {
      if (address.toLowerCase() === account.toLowerCase()) {
        return {
          owner: jest.fn().mockResolvedValue(OWNER),
          verifier: jest.fn().mockResolvedValue(verifier),
          relayer: jest.fn().mockResolvedValue(relayerWallet.address),
          nonce: jest.fn().mockResolvedValue(ethers.BigNumber.from(0)),
        };
      }
      return {
        symbol: jest.fn().mockResolvedValue('mUSDC'),
        name: jest.fn().mockResolvedValue('Mock USD Coin'),
        balanceOf: jest.fn().mockResolvedValue(ethers.BigNumber.from('0')),
      };
    }) as never);

    const plan = await preparePQDeploymentPlan({
      owner: OWNER,
      chainId: 11_155_111,
      rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
      transferKind: 'erc20',
      settings: {
        deployerPrivateKey: relayerWallet.privateKey,
        deploymentsByChainId: {
          '11155111': {
            verifierAddress: verifier,
            tokenAddress: token,
            accountAddress: account,
          },
        },
      },
    });
    expect(plan.account).toBe(account);
    expect(plan.token).toBe(token);
  });

  test('supports prepareDevnetEnvironment via hosted externalDeployerUrl without local private key', async () => {
    const mockAxios = axios as unknown as {
      post: jest.Mock;
    };
    const verifier = ethers.utils.getAddress(`0x${'14'.repeat(20)}`);
    const token = ethers.utils.getAddress(`0x${'03'.repeat(20)}`);
    const account = ethers.utils.getAddress(`0x${'94'.repeat(20)}`);
    const relayer = ethers.utils.getAddress(`0x${'be'.repeat(20)}`);

    mockAxios.post.mockResolvedValueOnce({
      data: {
        verifier,
        token,
        account,
        relayerAddress: relayer,
        deployerEthBalanceWei: '34553000000000000',
        ownerEthBalanceWei: '3000000000000000',
        accountEthBalanceWei: '0',
        accountTokenBalance: '10000000',
        ownerTokenBalance: '10000000',
        accountNonce: 0,
      },
    });

    const { prepareDevnetEnvironment } = await import('./pqDevnetManager');
    const res = await prepareDevnetEnvironment({
      chainId: 11_155_111,
      ownerAddress: OWNER,
      settings: {
        externalDeployerUrl: 'https://pro2-pq-relayer.example.workers.dev/',
      },
    });

    expect(mockAxios.post).toHaveBeenCalledWith(
      'https://pro2-pq-relayer.example.workers.dev/prepare',
      expect.objectContaining({
        owner: OWNER,
        chainId: 11_155_111,
      }),
    );
    expect(res.deployerAddress).toBe(relayer);
    expect(res.account).toBe(account);
    expect(res.accountTokenBalance).toBe('10000000');
  });
});
