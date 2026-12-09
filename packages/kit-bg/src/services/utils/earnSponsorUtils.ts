import type { IGasPayer } from '@onekeyhq/shared/types/fee';
import type {
  IEarnSponsorEligibility,
  IEarnSponsorInfo,
} from '@onekeyhq/shared/types/staking';

const GAS_PAYERS: IGasPayer[] = ['user', 'megafuel', 'gasAccount'];

/** An eligibility read is kept at most this long, whatever its expiresAt */
export const EARN_SPONSOR_ELIGIBILITY_MAX_AGE_MS = 5 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isGasPayer(value: unknown): value is IGasPayer {
  return GAS_PAYERS.some((payer) => payer === value);
}

function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/**
 * The sponsor block of estimate-fee and borrow/estimate-fee (WAYS-05): none
 * unless `sponsored` is a boolean and `payer` a known payer.
 */
export function parseEarnSponsor(raw: unknown): IEarnSponsorInfo | undefined {
  if (
    !isRecord(raw) ||
    typeof raw.sponsored !== 'boolean' ||
    !isGasPayer(raw.payer)
  ) {
    return undefined;
  }
  const sponsorName = optionalText(raw.sponsorName);
  const reason = optionalText(raw.reason);
  return {
    sponsored: raw.sponsored,
    payer: raw.payer,
    ...(sponsorName ? { sponsorName } : {}),
    ...(reason ? { reason } : {}),
    ...(typeof raw.coversApproval === 'boolean'
      ? { coversApproval: raw.coversApproval }
      : {}),
  };
}

/**
 * A fee estimate with its sponsor block parsed, since the server's value is
 * not trusted as typed; a malformed one is left out.
 */
export function withParsedEarnSponsor<T extends { sponsor?: IEarnSponsorInfo }>(
  fee: T,
): T {
  const sponsor = parseEarnSponsor(fee.sponsor);
  if (sponsor) {
    return { ...fee, sponsor };
  }
  const withoutSponsor = { ...fee };
  delete withoutSponsor.sponsor;
  return withoutSponsor;
}

/**
 * Whether the server sponsors every transaction the action signs: not when
 * the user pays, and an approval before it must be covered too. The UI adds
 * its own filters (external or watching account, custom RPC, Gas Account
 * default off) on top.
 */
export function isEarnSponsorCovering(
  sponsor: Pick<IEarnSponsorInfo, 'sponsored' | 'payer' | 'coversApproval'>,
  needsApproval: boolean,
): boolean {
  return (
    sponsor.sponsored === true &&
    sponsor.payer !== 'user' &&
    (!needsApproval || sponsor.coversApproval === true)
  );
}

/**
 * GET /earn/v1/sponsor/eligibility's answer (B8): none unless it is a valid
 * sponsor block with a policyId and an expiresAt in ms still ahead of `now`
 * (a value in seconds reads as long past).
 */
export function parseEarnSponsorEligibility(
  raw: unknown,
  now: number,
): IEarnSponsorEligibility | undefined {
  const sponsor = parseEarnSponsor(raw);
  if (!sponsor || !isRecord(raw)) {
    return undefined;
  }
  const { expiresAt } = raw;
  const policyId = optionalText(raw.policyId);
  if (
    typeof expiresAt !== 'number' ||
    !Number.isFinite(expiresAt) ||
    expiresAt <= now ||
    !policyId
  ) {
    return undefined;
  }
  return {
    sponsored: sponsor.sponsored,
    payer: sponsor.payer,
    ...(sponsor.reason ? { reason: sponsor.reason } : {}),
    ...(sponsor.coversApproval !== undefined
      ? { coversApproval: sponsor.coversApproval }
      : {}),
    expiresAt,
    policyId,
  };
}

/** How long an eligibility read may be reused: until it expires, at most 5 min */
export function getEarnSponsorEligibilityMaxAgeMs(
  eligibility: Pick<IEarnSponsorEligibility, 'expiresAt'>,
  now: number,
): number {
  return Math.max(
    0,
    Math.min(eligibility.expiresAt - now, EARN_SPONSOR_ELIGIBILITY_MAX_AGE_MS),
  );
}

/**
 * The deposit guide's reading (B8): sponsored only for an unexpired answer
 * that covers the approval when one is needed. Anything else (switch off, no
 * answer, expired) counts as not sponsored, so the guide keeps its fee step.
 */
export function isEligibilitySponsored(
  eligibility: IEarnSponsorEligibility | undefined,
  needsApproval: boolean,
  now: number = Date.now(),
): boolean {
  return Boolean(
    eligibility &&
    eligibility.expiresAt > now &&
    isEarnSponsorCovering(eligibility, needsApproval),
  );
}
