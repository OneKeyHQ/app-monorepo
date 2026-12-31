/* oxlint-disable @cspell/spellchecker */
import { OneKeyLocalError } from '../errors';

export const PQ_DEMO_PATH = "m/44'/60'/0'/0/0";
export const PQ_SEPOLIA_CHAIN_ID = 11_155_111;
export const PQ_SEPOLIA_NETWORK_ID = 'evm--11155111';
export const PQ_PAYMENT_ADDRESS = '0x2B2570E5e802c19F62dA053D29f26DC7D1E5aa0D';
export const PQ_ETH_LIMIT = '0.001';
export const PQ_MUSDC_LIMIT = '10';
export const PQ_DEMO_CHAIN_ID = 31_337;
export const PQ_DEMO_NETWORK_ID = 'evm--31337';
export const PQ_DEMO_NETWORK_NAME = 'OneKey PQ Devnet (31337)';
export const PQ_DEMO_DEFAULT_RPC_URL = 'http://127.0.0.1:8545';
// Standard local Anvil/Hardhat devnet test account #0 private key (devnet 31337 only).
export const PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY =
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

export const PQ_DEMO_ALGORITHM = 'leanSPHINCS:160-v1' as const;
export const PQ_DEMO_PUBLIC_KEY_BYTES = 40;
export const PQ_DEMO_SIGNATURE_BYTES = 6772;
export const PQ_DEMO_AMOUNT = 1_000_000;
export const PQ_DEMO_ACCOUNT_NONCE = 0;
export const PQ_DEMO_MIN_GAS_LIMIT = 500_000;
export const PQ_DEMO_GAS_LIMIT = 600_000;
export const PQ_DEMO_MAX_FEE_PER_GAS = 2_000_000_000;
export const PQ_DEMO_MAX_PRIORITY_FEE_PER_GAS = 100_000_000;
export const PQ_DEMO_EIP712_NAME = 'OneKeyPro2Lean160';
export const PQ_DEMO_EIP712_VERSION = '1';

export type IPQDemoProtocolMode = 'pq_digest' | 'legacy_transfer';

// Listed firmware networks configured with SLIP-44 coin type 1 (e.g. Sepolia 11155111).
// Pro 2 df848884 PQ transfer (20130/20131) validates path strictly via chain keychain schema.
// Generic PQ Digest (20140/20141, firmware 3c0f2a7+) uses standard EVM derivation paths.
export const PQ_DEMO_SLIP44_ONE_TESTNET_CHAIN_IDS = new Set<number>([
  3, 4, 5, 6, 9, 12, 13, 16, 18, 31, 62, 63, 67, 97, 162, 256, 420, 595, 821,
  1001, 1007, 1140, 1287, 19_515, 43_113, 44_787, 49_797, 62_320, 73_799,
  78_110, 80_001, 246_785, 11_155_111, 99_415_706,
]);

export function resolvePQHardwarePath(
  chainId?: number | string | null,
  accountPath?: string,
  protocolMode: IPQDemoProtocolMode = 'pq_digest',
): string {
  const normalized = (accountPath?.trim() || PQ_DEMO_PATH).replace(/h/gi, "'");
  if (protocolMode !== 'legacy_transfer') {
    return normalized;
  }
  if (chainId === null || chainId === undefined) {
    return normalized;
  }
  const numericChainId = Number(chainId);
  if (
    Number.isFinite(numericChainId) &&
    PQ_DEMO_SLIP44_ONE_TESTNET_CHAIN_IDS.has(numericChainId)
  ) {
    return normalized.replace(/^m\/44'\/60'\//i, "m/44'/1'/");
  }
  return normalized;
}

export const PQ_DEMO_PUBLIC_RPC_URLS: Record<number, string> = {
  1: 'https://ethereum-rpc.publicnode.com',
  11_155_111: 'https://ethereum-sepolia-rpc.publicnode.com',
  8453: 'https://mainnet.base.org',
  84_532: 'https://sepolia.base.org',
  42_161: 'https://arb1.arbitrum.io/rpc',
  421_614: 'https://sepolia-rollup.arbitrum.io/rpc',
  560_048: 'https://ethereum-hoodi-rpc.publicnode.com',
  31_337: PQ_DEMO_DEFAULT_RPC_URL,
};

export function getDefaultPQRpcUrl(chainId?: number | string | null): string {
  const numericChainId = Number(chainId);
  if (Number.isSafeInteger(numericChainId) && numericChainId > 0) {
    return PQ_DEMO_PUBLIC_RPC_URLS[numericChainId] ?? '';
  }
  return '';
}

export type IPQDemoChainDeployment = {
  rpcUrl?: string;
  verifierAddress?: string;
  tokenAddress?: string;
  accountAddress?: string;
  ownerAddress?: string;
  relayerAddress?: string;
  externalDeployerUrl?: string;
};

export type IPQDemoSettingsAtom = {
  enabled: boolean;
  protocolMode: IPQDemoProtocolMode;
  routeNativeEthSends: boolean;
  rpcUrl: string;
  deployerPrivateKey: string;
  verifierAddress: string;
  tokenAddress: string;
  accountAddress: string;
  externalDeployerUrl: string;
  deploymentsByChainId: Record<string, IPQDemoChainDeployment>;
};

// Shared stateless/permissionless per-chain preset deployments (e.g. Sepolia
// LeanSphincs verifier + permissionless MockUSDC) so QA testers do not need
// to re-deploy heavy shared contracts. Never place funded mainnet keys here.
export const PQ_DEMO_PRESET_DEPLOYMENTS: Record<
  number,
  Partial<IPQDemoChainDeployment>
> = {
  [PQ_SEPOLIA_CHAIN_ID]: {
    relayerAddress: '0xbE84731f64162A7C839363c9C3795396c2190b51',
    rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
    verifierAddress: '0x148E83a2bEcB93e9ef288e7336b990593a9B722a',
    tokenAddress: '0x03861b4891577B184fd1595ABa05f5Ba92fd6FFb',
    externalDeployerUrl: 'https://pro2-pq-relayer.onekey-pro2-pq.workers.dev',
  },
};

export function getPqDemoPresetDeployment(
  chainId: number,
): Partial<IPQDemoChainDeployment> | undefined {
  return PQ_DEMO_PRESET_DEPLOYMENTS[chainId];
}

export type IPQDemoQaPresetPayload = {
  version: 1;
  chainId: number;
  rpcUrl?: string;
  verifierAddress?: string;
  tokenAddress?: string;
  accountAddress?: string;
  deployerPrivateKey?: string;
  externalDeployerUrl?: string;
};

const ETH_ADDR_RE = /^0x[0-9a-fA-F]{40}$/;
const HEX_KEY_RE = /^(0x)?[0-9a-fA-F]{64}$/;

function cleanOptionalPresetAddress(
  value: unknown,
  field: string,
): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!ETH_ADDR_RE.test(trimmed)) {
    throw new OneKeyLocalError(`Invalid QA preset ${field}: ${trimmed}`);
  }
  return trimmed;
}

export function serializePqDemoQaPreset(
  payload: IPQDemoQaPresetPayload,
): string {
  const clean: IPQDemoQaPresetPayload = {
    version: 1,
    chainId: Number(payload.chainId),
    ...(payload.rpcUrl?.trim() ? { rpcUrl: payload.rpcUrl.trim() } : {}),
    ...(payload.verifierAddress?.trim()
      ? { verifierAddress: payload.verifierAddress.trim() }
      : {}),
    ...(payload.tokenAddress?.trim()
      ? { tokenAddress: payload.tokenAddress.trim() }
      : {}),
    ...(payload.accountAddress?.trim()
      ? { accountAddress: payload.accountAddress.trim() }
      : {}),
    ...(payload.deployerPrivateKey?.trim()
      ? { deployerPrivateKey: payload.deployerPrivateKey.trim() }
      : {}),
    ...(payload.externalDeployerUrl?.trim()
      ? { externalDeployerUrl: payload.externalDeployerUrl.trim() }
      : {}),
  };
  return JSON.stringify(clean);
}

export function parsePqDemoQaPreset(rawInput: string): IPQDemoQaPresetPayload {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new OneKeyLocalError('Paste a QA preset JSON string first');
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    throw new OneKeyLocalError('Invalid QA preset JSON');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new OneKeyLocalError('Invalid QA preset payload');
  }
  const chainId = Number(parsed.chainId);
  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new OneKeyLocalError('Invalid QA preset chainId');
  }
  const rpcUrl =
    typeof parsed.rpcUrl === 'string' && parsed.rpcUrl.trim()
      ? parsed.rpcUrl.trim()
      : undefined;
  const externalDeployerUrl =
    typeof parsed.externalDeployerUrl === 'string' &&
    parsed.externalDeployerUrl.trim()
      ? parsed.externalDeployerUrl.trim()
      : undefined;
  let deployerPrivateKey: string | undefined;
  if (
    typeof parsed.deployerPrivateKey === 'string' &&
    parsed.deployerPrivateKey.trim()
  ) {
    const rawKey = parsed.deployerPrivateKey.trim();
    if (!HEX_KEY_RE.test(rawKey)) {
      throw new OneKeyLocalError('Invalid QA preset deployerPrivateKey');
    }
    deployerPrivateKey = rawKey.startsWith('0x') ? rawKey : `0x${rawKey}`;
  }
  return {
    version: 1,
    chainId,
    rpcUrl,
    verifierAddress: cleanOptionalPresetAddress(
      parsed.verifierAddress,
      'verifierAddress',
    ),
    tokenAddress: cleanOptionalPresetAddress(
      parsed.tokenAddress,
      'tokenAddress',
    ),
    accountAddress: cleanOptionalPresetAddress(
      parsed.accountAddress,
      'accountAddress',
    ),
    deployerPrivateKey,
    externalDeployerUrl,
  };
}

export const PQ_DEMO_SETTINGS_DEFAULT: IPQDemoSettingsAtom = {
  enabled: false,
  protocolMode: 'pq_digest',
  routeNativeEthSends: false,
  rpcUrl: '',
  deployerPrivateKey: '',
  verifierAddress: '',
  tokenAddress: '',
  accountAddress: '',
  externalDeployerUrl: '',
  deploymentsByChainId: {},
};
