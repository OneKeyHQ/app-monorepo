import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';
import { buildSubsidyLogError } from '../subsidyLogError';

// Local diagnostics of the subsidy center. The page swallows its failures on
// purpose (its own retry states, no global toast), so these lines are the
// only trace of them. They carry actions, paging, flags and redacted error
// classes; never a redeem code, a token, a header, an address or a member id.
export class SubsidyScene extends BaseScene {
  // A record query the Prime endpoint answered with an error, or that was
  // dropped because the OneKey ID session changed while it was in flight.
  @LogToLocal({ level: 'error' })
  public queryRequestFailed({
    query,
    isPinnedToMember,
    paramKeys,
    isToastSilenced,
    error,
  }: {
    query: 'history' | 'summary';
    isPinnedToMember: boolean;
    paramKeys: string[];
    isToastSilenced: boolean;
    error: unknown;
  }) {
    return {
      query,
      isPinnedToMember,
      paramKeys,
      isToastSilenced,
      ...buildSubsidyLogError(error),
    };
  }

  // One step of a record query on the page: where its data came from and how
  // it ended. A failed reload (`isReload`) leaves the earlier data on screen,
  // flagged as not refreshed; `dropped` is a response that arrived after its
  // identity or page had been left. `isPoll` is the reload that runs while a
  // pending record is on screen; when it fails the page shows no change.
  // `skipped` is a poll answered with a partial list, which is not shown.
  @LogToLocal()
  public recordsQuery({
    scope,
    phase,
    isReload,
    isPoll,
    fromCache,
    error,
  }: {
    scope: string;
    phase: 'start' | 'loaded' | 'failed' | 'dropped' | 'skipped';
    isReload: boolean;
    isPoll?: boolean;
    fromCache?: boolean;
    error?: unknown;
  }) {
    return {
      scope,
      phase,
      isReload,
      isPoll,
      fromCache,
      ...buildSubsidyLogError(error),
    };
  }

  // What a history page answered. `total: null` is the server saying it
  // could not count, which switches the pager to previous / next;
  // `isPartial` is a source that failed behind a list that is not empty.
  @LogToLocal()
  public historyPageLoaded({
    page,
    limit,
    count,
    total,
    isPartial,
    hasMore,
  }: {
    page: number;
    limit: number;
    count: number;
    total: number | null | undefined;
    isPartial: boolean;
    hasMore: boolean;
  }) {
    return { page, limit, count, total, isPartial, hasMore };
  }

  @LogToLocal({ level: 'error' })
  public tronInventoryReadFailed({
    networkId,
    isRejectedByBody,
    error,
  }: {
    networkId: string;
    // The proxy answered, with a body that says the read did not succeed.
    isRejectedByBody: boolean;
    error?: unknown;
  }) {
    return { networkId, isRejectedByBody, ...buildSubsidyLogError(error) };
  }

  // The GMT+8 day ended while the page was open: confirmed claims are
  // dropped and the inventory is read again.
  @LogToLocal()
  public tronClaimDayReset({
    reason,
    hadInventory,
  }: {
    reason: 'inventoryTimer' | 'confirmedClaimTimer';
    hadInventory: boolean;
  }) {
    return { reason, hadInventory };
  }

  // How a free claim or a code redemption ended. `isEmptyBody` is the
  // delivered issuance the proxy answers with no body at all, which the page
  // counts as a success.
  @LogToLocal()
  public tronIssuanceSettled({
    kind,
    networkId,
    outcome,
    isEmptyBody,
    isCountedForToday,
    error,
  }: {
    kind: 'claim' | 'redeem';
    networkId: string;
    outcome: 'delivered' | 'rejectedByBody' | 'requestFailed';
    isEmptyBody?: boolean;
    // False for a claim that crossed the daily reset while it was in flight.
    isCountedForToday?: boolean;
    error?: unknown;
  }) {
    return {
      kind,
      networkId,
      outcome,
      isEmptyBody,
      isCountedForToday,
      // A supplier message can quote the redeem code back.
      ...buildSubsidyLogError(error, { omitMessage: kind === 'redeem' }),
    };
  }
}
