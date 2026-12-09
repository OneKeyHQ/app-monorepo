// Shapes of the planned rebate prize-claim endpoints (OK-68864): code
// resolve, claim submit and claim history. Draft until the server contract
// is final.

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

export type IPrizeResolveResult =
  | { ok: true; config: IPrizeClaimConfig; myClaim?: IPrizeClaimRecord }
  | { ok: false; message: string };

export type IPrizeSubmitResult =
  | { ok: true; record: IPrizeClaimRecord }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };
