export type IExternalEarnReturnOwner = {
  accountId: string;
  ownerToken: string;
  ownerRevision: string;
};

export type IExternalEarnReturnGuard = {
  isCurrent: () => boolean;
  verify: () => Promise<boolean>;
  dispose: () => void;
};

export function createExternalEarnReturnGuard(
  _owner: IExternalEarnReturnOwner,
): IExternalEarnReturnGuard | undefined {
  return undefined;
}
