import type { IBtcRewardVerifyCodeData } from './type';

// Shapes of the rebate prize-claim endpoints (OK-68864): code resolve,
// claim submit and claim history.

export type IPrizeFieldType =
  | 'text'
  | 'textarea'
  | 'email'
  | 'phone'
  | 'select'
  | 'address'
  | 'checkbox';

export type IPrizeFieldPattern = 'digits' | 'alphanumeric';

export interface IPrizeFieldOption {
  value: string;
  label?: string;
}

/** One form field; `label` is already localized by the server. */
export interface IPrizeClaimField {
  key: string;
  type: IPrizeFieldType;
  label: string;
  required: boolean;
  minLength?: number;
  maxLength?: number;
  pattern?: IPrizeFieldPattern;
  options?: IPrizeFieldOption[];
}

export interface IPrizeCountry {
  code: string;
  name: string;
  dialCode: string;
}

export type IPrizeItemKind = 'physical' | 'infoOnly';

export interface IPrizeItem {
  prizeId: string;
  kind: IPrizeItemKind;
  imageUrl?: string;
  name?: string;
  description?: string;
}

/** What `code/resolve` returns for a prize code, in the user's language. */
export interface IPrizeClaimConfig {
  campaignId: string;
  configVersion: number;
  title: string;
  description?: string;
  prize: IPrizeItem;
  fields: IPrizeClaimField[];
  privacyNotice: string;
  successTitle: string;
  successDescription?: string;
  endAt: string;
  /** Present when a field needs a country (phone, address). */
  countries?: IPrizeCountry[];
}

export interface IPrizePhoneValue {
  /** ISO code of the chosen country; several share a dial code (+1). */
  country: string;
  dialCode: string;
  number: string;
}

export interface IPrizeAddressValue {
  country: string;
  region?: string;
  city: string;
  line1: string;
  line2?: string;
  postalCode?: string;
}

export type IPrizeAnswerValue =
  | string
  | boolean
  | IPrizePhoneValue
  | IPrizeAddressValue
  | undefined;

export type IPrizeAnswers = Record<string, IPrizeAnswerValue>;

export enum EPrizeClaimStatus {
  Submitted = 'submitted',
  Shipped = 'shipped',
  Completed = 'completed',
  Rejected = 'rejected',
}

export interface IPrizeMaskedAnswer {
  key: string;
  label: string;
  value: string;
}

/** A claim as listed in redemption history (masked; never full answers). */
export interface IPrizeClaimRecord {
  claimId: string;
  code: string;
  campaignTitle: string;
  prize: IPrizeItem;
  status: EPrizeClaimStatus;
  submittedAt: string;
  shipping?: { carrier: string; trackingNo: string; shippedAt: string };
  rejectReason?: string;
  maskedAnswers: IPrizeMaskedAnswer[];
}

export enum EPrizeRedemptionErrorCode {
  UpgradeRequired = 100_700,
  /** Unknown or voided code, or a draft campaign. */
  CodeInvalid = 100_701,
  /** Used by another device, or already submitted from this one. */
  CodeUsed = 100_703,
  CampaignNotStarted = 100_704,
  CampaignEnded = 100_705,
  CampaignPaused = 100_706,
  /** The form changed since it was resolved; resolve again and resubmit. */
  ConfigChanged = 100_707,
}

export type IRedemptionCodeType =
  | 'prizeCampaign'
  | 'btcReward'
  | 'rebateLevel'
  | 'prime'
  | 'unsupported';

/** `POST /rebate/v1/redemption-center/code/resolve`. */
export interface IRedemptionCodeResolveData {
  normalizedCode: string;
  type: IRedemptionCodeType;
  requiresLogin: boolean;
  /** Localized hint for `unsupported` codes (e.g. update the App). */
  message?: string;
  /** Same fields as btc-reward/verify-code, set for an unused BTC code. */
  btcReward: IBtcRewardVerifyCodeData | null;
  prizeCampaign: (IPrizeClaimConfig & { myClaim?: IPrizeClaimRecord }) | null;
}

/** Answers as the server takes them: phone in E.164, empty optionals left out. */
export type IPrizeSubmitAnswerValue = string | boolean | IPrizeAddressValue;

export interface IPrizeClaimSubmitParams {
  code: string;
  configVersion: number;
  answers: Record<string, IPrizeSubmitAnswerValue>;
  /** Same key for retries of the same payload (kept 24h by the server). */
  idempotencyKey: string;
}

export interface IPrizeClaimSubmitData {
  claimId: string;
  status: EPrizeClaimStatus;
  submittedAt: string;
}
