// The network fee row's words that have no translations yet; they join the translation files with the rest of the new
// page's words.
export const TX_FEE_ROW_PENDING_COPY = {
  free: 'Free',
  couldNotEstimate: 'Couldn’t estimate the fee',
  unavailable: 'Network fee unavailable',
  updating: 'Updating network fee',
  unusuallyHigh: 'Unusually high',
  highFee: 'High network fee',
  highFeeTitle: 'Unusually high network fee',
  highFeeDescription: 'Pick a lower fee, or try again later.',
  addAtLeast: (amount: string) => `Add at least ${amount}`,
  coversUpTo: (amount: string) => `Covers a network fee of up to ${amount}`,
  setAsDefault: (network: string) => `Set as default on ${network}`,
};
