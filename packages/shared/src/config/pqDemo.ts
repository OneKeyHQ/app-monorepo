/* oxlint-disable @cspell/spellchecker */
export const PQ_DEMO_PATH = "m/44'/60'/0'/0/0";
export const PQ_DEMO_CHAIN_ID = 31_337;
export const PQ_DEMO_NETWORK_ID = 'evm--31337';
export const PQ_DEMO_NETWORK_NAME = 'OneKey PQ Devnet (31337)';
export const PQ_DEMO_DEFAULT_RPC_URL = 'http://127.0.0.1:8545';
// Standard local Anvil/Hardhat devnet test account #0 private key (never use in production).
export const PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY =
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

export const PQ_DEMO_ALGORITHM = 'leanSPHINCS:160-v1' as const;
export const PQ_DEMO_PUBLIC_KEY_BYTES = 40;
export const PQ_DEMO_SIGNATURE_BYTES = 6772;
export const PQ_DEMO_AMOUNT = 1_000_000;
export const PQ_DEMO_ACCOUNT_NONCE = 0;
export const PQ_DEMO_GAS_LIMIT = 1_000_000;
export const PQ_DEMO_MAX_FEE_PER_GAS = 2_000_000_000;
export const PQ_DEMO_MAX_PRIORITY_FEE_PER_GAS = 100_000_000;
export const PQ_DEMO_EIP712_NAME = 'OneKeyPro2Lean160';
export const PQ_DEMO_EIP712_VERSION = '1';

export type IPQDemoSettingsAtom = {
  enabled: boolean;
  rpcUrl: string;
  deployerPrivateKey: string;
  verifierAddress: string;
  tokenAddress: string;
  accountAddress: string;
  externalDeployerUrl: string;
};

export const PQ_DEMO_SETTINGS_DEFAULT: IPQDemoSettingsAtom = {
  enabled: false,
  rpcUrl: PQ_DEMO_DEFAULT_RPC_URL,
  deployerPrivateKey: PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY,
  verifierAddress: '',
  tokenAddress: '',
  accountAddress: '',
  externalDeployerUrl: '',
};
