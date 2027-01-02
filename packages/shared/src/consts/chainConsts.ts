export const BTC_TX_PLACEHOLDER_VSIZE = 79; // calculate_vsize(["P2WPKH"], [])
export const BTC_FIRST_TAPROOT_PATH = "m/86'/0'/0'";

// btc find-address feature: max non-hardened BIP32 child index (2^31 - 1)
export const BTC_FIND_ADDRESS_MAX_INDEX = 2 ** 31 - 1;

// btc find-address feature: receive indexes covered by the server gap scan
// on a never-used account (0..20 inclusive). Used as the floor for the
// max-auto-scanned-index computation when the fresh-address cache is empty
// (offline / never fetched) so the input validation stays consistent.
export const BTC_FIND_ADDRESS_FALLBACK_MAX_SCANNED_INDEX = 20;

// Tron constants live in shared/consts so the eager main bundle does not
// have to reach into @onekeyhq/core/src/chains/ (forbidden in the main
// bundle under the three-bundle rules). All entries are pure data with no
// runtime dependencies, so keeping them in the common layer is safe.
export const tronTokenAddressMainnet: Record<string, string> = {
  TRX: 'native',
  USDT: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
  USDD: 'TXDk8mbtRbXeYuMNS83CfKPaYYT8XWv9Hz',
};

export const tronTokenAddressTestnet: Record<string, string> = {
  TRX: 'native',
  USDT: 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf',
  USDD: 'TLSKhknqGdvLZyEocevYQ4FTygCVR7PB6F',
};

// The same on mainnet and testnet.
export const tronTokenDecimals: Record<string, number> = {
  TRX: 6,
  USDT: 6,
  USDD: 18,
};

// Accounts that energy rentals are paid to, per network. A payment has to go
// to one of them once a network lists any.
export const tronRentalRecipientsMainnet: string[] = [];
export const tronRentalRecipientsTestnet: string[] = [];

export const TRON_SOURCE_FLAG_TESTNET = 'test';
export const TRON_SOURCE_FLAG_MAINNET = '1key';

export const TRON_MESSAGE_PREFIX = '\x19TRON Signed Message:\n';

export const TRON_TX_EXPIRATION_TIME = 60 * 10; // 10 minutes

// Fee limit (sun) TronWeb gives a contract call that names none.
export const TRON_DEFAULT_FEE_LIMIT = 150_000_000;
// Chain parameter getMaxFeeLimit (sun).
export const TRON_MAX_FEE_LIMIT = 15_000_000_000;
// Chain parameter getEnergyFee (sun per energy), for when the node cannot
// be asked.
export const TRON_FALLBACK_ENERGY_PRICE = 100;

export const TRON_SCAN_STAKING_URL = 'https://tronscan.io/#/wallet/resources';
export const TRON_SCAN_VOTE_URL = 'https://tronscan.io/#/sr/votes';
