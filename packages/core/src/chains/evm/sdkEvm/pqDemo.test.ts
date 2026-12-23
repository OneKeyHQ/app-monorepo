/* oxlint-disable @cspell/spellchecker */
import {
  PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY,
  PQ_DEMO_GAS_LIMIT,
  PQ_DEMO_MAX_FEE_PER_GAS,
  PQ_DEMO_MAX_PRIORITY_FEE_PER_GAS,
  resolvePQHardwarePath,
} from '@onekeyhq/shared/src/config/pqDemo';

import { ethers } from './ethers';
import {
  buildPQUnsignedEip1559Tx,
  computePQAccountExecuteData,
  computePQInnerDigest,
  computePQTokenTransferData,
  computePQUnsignedEip1559Hash,
  decodePQERC20TransferData,
  finalizePQSignedEip1559Tx,
  isPQDemoChainId,
  isPQDemoEligiblePath,
  predictCreateAddress,
} from './pqDemo';

// Vectors from guowei0105/firmware-pro2 @ 4929c794 test_ethereum_pq_demo.py
const OWNER = `0x${'01'.repeat(20)}`;
const TOKEN = `0x${'02'.repeat(20)}`;
const ACCOUNT = `0x${'03'.repeat(20)}`;
const PQ_SIG = `0x${Array.from({ length: 6772 }, (_, i) =>
  (i % 251).toString(16).padStart(2, '0'),
).join('')}`;

describe('pqDemo EVM helpers', () => {
  test('matches firmware test vector inner EIP-712 digest and outer EIP-1559 unsigned hash', () => {
    const innerDigest = computePQInnerDigest({
      account: ACCOUNT,
      token: TOKEN,
      recipient: OWNER,
    });
    expect(innerDigest).toBe(
      '0x8c0d11784cc9449271b9c753dffef5f8fb3aa22600863278eb03cdb694290aa8',
    );

    const transferData = computePQTokenTransferData({ recipient: OWNER });
    const executeData = computePQAccountExecuteData({
      token: TOKEN,
      transferData,
      pqSignature: PQ_SIG,
    });
    const unsignedTx = buildPQUnsignedEip1559Tx({
      account: ACCOUNT,
      nonce: 7,
      executeData,
      gasLimit: 1_000_000,
    });
    const unsignedHash = computePQUnsignedEip1559Hash(unsignedTx);
    expect(unsignedHash).toBe(
      '0x8ee32eb3eaf5e9823fa7bdfce6b2836b81a4c7dbf54a066acd8a07a33dda27db',
    );
  });

  test('verifies ECDSA recovery for both yParity 0 and 1 and rejects mismatched hash/owner', () => {
    const testPrivKey =
      '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
    const wallet = new ethers.Wallet(testPrivKey);
    const transferData = computePQTokenTransferData({
      recipient: wallet.address,
    });
    const executeData = computePQAccountExecuteData({
      token: TOKEN,
      transferData,
      pqSignature: PQ_SIG,
    });
    const unsignedTx = buildPQUnsignedEip1559Tx({
      account: ACCOUNT,
      nonce: 0,
      executeData,
    });
    const unsignedHash = computePQUnsignedEip1559Hash(unsignedTx);
    // eslint-disable-next-line no-underscore-dangle
    const sig = wallet._signingKey().signDigest(unsignedHash);

    const finalized = finalizePQSignedEip1559Tx({
      unsignedTx,
      expectedOwner: wallet.address,
      expectedUnsignedHash: unsignedHash,
      r: sig.r,
      s: sig.s,
      yParity: sig.recoveryParam,
    });
    const parsed = ethers.utils.parseTransaction(finalized.rawTx);
    expect(parsed.hash).toBe(finalized.txid);
    expect(parsed.from?.toLowerCase()).toBe(wallet.address.toLowerCase());
    expect(parsed.to?.toLowerCase()).toBe(ACCOUNT.toLowerCase());

    expect(() =>
      finalizePQSignedEip1559Tx({
        unsignedTx,
        expectedOwner: OWNER,
        expectedUnsignedHash: unsignedHash,
        r: sig.r,
        s: sig.s,
        yParity: sig.recoveryParam,
      }),
    ).toThrow('did not recover expected owner');

    expect(() =>
      finalizePQSignedEip1559Tx({
        unsignedTx,
        expectedOwner: wallet.address,
        expectedUnsignedHash: `0x${'ff'.repeat(32)}`,
        r: sig.r,
        s: sig.s,
        yParity: sig.recoveryParam,
      }),
    ).toThrow('does not match locally reconstructed');
  });

  test('predictCreateAddress matches standard Anvil #0 nonces 0..2', () => {
    const deployer = new ethers.Wallet(PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY)
      .address;
    expect(deployer).toBe('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266');
    expect(predictCreateAddress(deployer, 0).toLowerCase()).toBe(
      '0x5fbdb2315678afecb367f032d93f642f64180aa3',
    );
    expect(predictCreateAddress(deployer, 1).toLowerCase()).toBe(
      '0xe7f1725e7734ce288f8367e1bb143e90bb3f0512',
    );
    expect(predictCreateAddress(deployer, 2).toLowerCase()).toBe(
      '0x9fe46736679d2d9a65f0992f2272de9f3c7fa6e0',
    );
  });

  test('path, coin-type resolution, and chainId predicates support live EVM chains', () => {
    expect(isPQDemoEligiblePath("m/44'/60'/0'/0/0")).toBe(true);
    expect(isPQDemoEligiblePath('m/44h/60h/0h/0/0')).toBe(true);
    expect(isPQDemoEligiblePath("m/44'/60'/0'/0/2")).toBe(true);
    expect(isPQDemoEligiblePath("m/44'/60'/0'/0/0/1")).toBe(false);
    expect(resolvePQHardwarePath(11_155_111, "m/44'/60'/0'/0/0")).toBe(
      "m/44'/1'/0'/0/0",
    );
    expect(resolvePQHardwarePath(11_155_111, "m/44'/60'/0'/0/2")).toBe(
      "m/44'/1'/0'/0/2",
    );
    expect(resolvePQHardwarePath(84_532, "m/44'/60'/0'/0/0")).toBe(
      "m/44'/60'/0'/0/0",
    );
    expect(isPQDemoChainId(31_337)).toBe(true);
    expect(isPQDemoChainId('31337')).toBe(true);
    expect(isPQDemoChainId(11_155_111)).toBe(true);
    expect(isPQDemoChainId(1)).toBe(true);
    expect(isPQDemoChainId(0)).toBe(false);
  });

  test('decodePQERC20TransferData and multi-chain uint256 PQ signing helpers work together', () => {
    const recipient = '0x1111111111111111111111111111111111111111';
    const largeAmount = '20000000000000000000'; // 20e18 (> 2^64)
    const calldata = computePQTokenTransferData({
      recipient,
      amount: largeAmount,
    });
    expect(decodePQERC20TransferData(calldata)).toEqual({
      recipient: ethers.utils.getAddress(recipient),
      amount: largeAmount,
    });
    expect(decodePQERC20TransferData('0x')).toBeUndefined();
    expect(decodePQERC20TransferData('0x095ea7b3')).toBeUndefined();

    const digest = computePQInnerDigest({
      chainId: 11_155_111,
      account: ACCOUNT,
      token: TOKEN,
      recipient,
      amount: largeAmount,
      accountNonce: 3,
    });
    expect(digest).toMatch(/^0x[0-9a-f]{64}$/);

    const executeData = computePQAccountExecuteData({
      token: TOKEN,
      transferData: calldata,
      pqSignature: PQ_SIG,
    });
    const tx = buildPQUnsignedEip1559Tx({
      chainId: 11_155_111,
      account: ACCOUNT,
      nonce: 12,
      executeData,
      gasLimit: PQ_DEMO_GAS_LIMIT,
      maxFeePerGas: PQ_DEMO_MAX_FEE_PER_GAS,
      maxPriorityFeePerGas: PQ_DEMO_MAX_PRIORITY_FEE_PER_GAS,
    });
    expect(tx.chainId).toBe(11_155_111);
    expect(ethers.BigNumber.from(tx.gasLimit).toNumber()).toBe(
      PQ_DEMO_GAS_LIMIT,
    );
    expect(computePQUnsignedEip1559Hash(tx)).toMatch(/^0x[0-9a-f]{64}$/);
  });
});
