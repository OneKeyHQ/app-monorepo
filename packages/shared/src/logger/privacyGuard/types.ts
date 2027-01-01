export enum ELogPrivacyKind {
  recoveryPhrase = 'recovery phrase',
  privateKey = 'private key',
  hexKey = 'possible private key',
  extendedPublicKey = 'extended public key',
  urlCredential = 'URL credential',
  walletAddress = 'wallet address',
  bytes = 'raw key bytes',
}

// `local` is a log file or the console. `server` is analytics, where a wallet
// address is private too.
export type ILogPrivacyDestination = 'local' | 'server';

// Part of a text to mask.
export type ISensitiveSpan = {
  start: number;
  end: number;
  kind: ELogPrivacyKind;
};

// Where a text is logged. `field` is the nearest named field, `undefined` for
// a plain argument.
export type ILogTextContext = {
  destination: ILogPrivacyDestination;
  event: string;
  field: string | undefined;
};
