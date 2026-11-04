// English until these get their keys with the confirm page's new copy.
export const SIGN_GUARD_PENDING_COPY = {
  holdToConfirmAnyway: 'Hold to confirm anyway',
  releaseToConfirm: 'Release to confirm',
  confirmAnyway: 'Confirm anyway',
  clickAgainToConfirm: 'Click again to confirm',
  reject: 'Reject',
  notSent: 'Not sent',
  checkIncomplete: 'Check incomplete',
  stillChecking: (host: string) => `Still checking ${host}`,
  stillCheckingPrime: 'Still running the Prime check',
  noRiskInSignature: 'No risk detected in the signature',
  noRiskInTransaction: 'No risk detected in the transaction',
  cannotReadTransaction: "SignGuard can't read this transaction",
  siteNotVerified: (host: string) => `${host} isn't verified`,
  noRiskOnSite: (host: string) => `No risk detected on ${host}`,
  primeAvailable: 'Extra check available with Prime',
  // What a request gives away while its check isn't done.
  allowsTokens: (subject: string, amount: string, symbol: string) =>
    `${subject} lets another address spend up to ${amount} ${symbol}.`,
  allowsAllTokens: (subject: string, symbol: string) =>
    `${subject} lets another address spend any amount of your ${symbol}.`,
  allowsCollection: (subject: string, name: string) =>
    `${subject} lets another address move every item in ${name}.`,
  allowsUnknown: "SignGuard can't read what this transaction does.",
  thisSignature: 'This signature',
  thisTransaction: 'This transaction',
};
