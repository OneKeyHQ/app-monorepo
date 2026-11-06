// The new confirm page's words that have no translation yet. They move to Lokalise together once reviewed, and this
// file goes then.
export const SIGNATURE_CONFIRM_PENDING_COPY = {
  // S5.3: the button of a watch-only account's request.
  watchOnlyCantSign: "Watch-only accounts can't sign",
  // S5.2: a site's request from a wallet whose recovery phrase isn't backed up.
  backupNoteTitle: 'Back up your recovery phrase',
  backupNoteDesc: 'Needed before signing for sites.',
  walletNotBackedUp: 'Wallet not backed up',
  // Result card 4 (B): a request, or a history entry, with no asset change to show leads with these words. "To show",
  // as a contract call just sent may not be read yet.
  noAssetChange: 'No asset changes to show',
  // D3 (draft 18.1, 18.1b): the amount of the wallet's own approval before a swap. {amount} is the swap's, with its symbol;
  // the same words turn red when the field holds less (what is allowed, not what isn't).
  approvalThisSwapOnly: 'This swap only',
  approvalSwapNeedHint: 'At least the {amount} this swap uses',
} as const;
