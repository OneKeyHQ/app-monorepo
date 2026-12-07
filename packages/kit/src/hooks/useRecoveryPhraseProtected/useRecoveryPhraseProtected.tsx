type IRecoveryPhraseProtectedDialogType =
  | 'recoveryPhrase'
  | 'sensitiveInformation';

type IUseRecoveryPhraseProtectedOptions = {
  dialogType?: IRecoveryPhraseProtectedDialogType;
  enabled?: boolean;
};

export type ICaptureProtectionStatus =
  | 'idle'
  | 'pending'
  | 'active'
  | 'failed'
  | 'unsupported';

export type IUseRecoveryPhraseProtectedResult = {
  status: ICaptureProtectionStatus;
};

export const useRecoveryPhraseProtected = (
  options?: IUseRecoveryPhraseProtectedOptions,
): IUseRecoveryPhraseProtectedResult => {
  const enabled = options?.enabled ?? true;
  return { status: enabled ? 'unsupported' : 'idle' };
};
