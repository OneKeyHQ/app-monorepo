export type ICloudPublicAccountImpl =
  | 'btc'
  | 'tbtc'
  | 'ltc'
  | 'doge'
  | 'bch'
  | 'neurai'
  | 'evm'
  | 'sol'
  | 'tron'
  | 'xrp'
  | 'nervos'
  | 'algo'
  | 'sui'
  | 'aptos'
  | 'bfc'
  | 'stellar'
  | 'cosmos'
  | 'dot'
  | 'cfx'
  | 'fil'
  | 'ada'
  | 'nexa'
  | 'ton'
  | 'kaspa'
  | 'near'
  | 'alph'
  | 'neo'
  | 'scdo'
  | 'dynex'
  | 'lightning'
  | 'tlightning'
  | 'nostr';

export type ICloudPublicAccountQrImpl = 'btc' | 'evm' | 'sol' | 'tron';

export type ICloudPublicAccountWalletKind = 'hardware' | 'hd' | 'qr';

// Public data only. Never add local IDs, device sessions, pairing data, or credentials.
export type ICloudPublicAccountSnapshot = {
  schema: 'onekey-public-account';
  version: 1 | 2 | 3;
  capabilities: string[];
  wallet: {
    kind: ICloudPublicAccountWalletKind;
    xfp: string;
    hidden: boolean;
  };
  account: {
    impl: ICloudPublicAccountImpl;
    type: 'simple' | 'utxo' | 'variant';
    networkId: string;
    coinType: string;
    path: string;
    pathIndex: number;
    template: string;
    idSuffix?: string;
    name: string;
    address: string;
    pub: string;
    xpub?: string;
    xpubSegwit?: string;
    relPath?: string;
    addresses?: Record<string, string>;
    networks?: string[];
    createAtNetwork?: string;
  };
};

export type ICloudPublicAccountSnapshotV4Shell = {
  schema: 'onekey-public-account';
  version: 4;
  capabilities: ['wallet-accounts-v4'];
  z: string;
};

export type ICloudPublicAccountSnapshotResult = {
  appliedSnapshotIds: string[];
  added: number;
  unchanged: number;
  pending: number;
  conflicts: number;
  rejected: number;
  cancelled: boolean;
};
