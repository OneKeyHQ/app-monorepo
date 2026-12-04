const isCurrent = () => true;
const verifyCurrent = async () => true;
const retry = async () => false;
const subscribe = () => () => undefined;

export function useVerifiedExternalWalletOwner(_accountId?: string) {
  return {
    ownerToken: undefined as string | undefined,
    validationRevision: '',
    sharedRevision: '',
    isReady: true,
    hasError: false,
    isCurrent,
    verifyCurrent,
    subscribe,
    retry,
  };
}
