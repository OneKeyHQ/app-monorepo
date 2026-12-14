import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type {
  IEarnFundingReplacement,
  IEarnFundingState,
} from '@onekeyhq/shared/types/earn/funding';

// What the chain says about one transaction: its finalized receipt ran or
// reverted, the node has none for it ('pending'), or the node could not
// tell ('unreadable')
export type IEarnFundingTxRead =
  | 'executed'
  | 'reverted'
  | 'pending'
  | 'unreadable';

export type IEarnFundingTxOutcome =
  // The action (the original or a speed-up) ran: settle with this hash
  | { type: 'executed'; txId: string }
  // The action reverted: nothing was spent
  | { type: 'reverted'; txId: string }
  // A cancel landed: the action never runs
  | { type: 'cancelled'; txId: string }
  // None of them landed and the sender's nonce has moved past theirs
  | { type: 'nonceConsumed' }
  | { type: 'pending' };

type ISubmittedTx = {
  txId: string;
  replacements?: IEarnFundingReplacement[];
};

type IRead = { candidate: IEarnFundingReplacement; read: IEarnFundingTxRead };

const decide = (reads: IRead[]): IEarnFundingTxOutcome | undefined => {
  const landed = reads.filter(
    ({ read }) => read === 'executed' || read === 'reverted',
  );
  // The chain runs at most one transaction per nonce: two receipts is a
  // reading to wait out, not an outcome
  if (landed.length > 1) return { type: 'pending' };
  const [first] = landed;
  if (!first) return undefined;
  if (first.candidate.cancel)
    return { type: 'cancelled', txId: first.candidate.txId };
  return first.read === 'reverted'
    ? { type: 'reverted', txId: first.candidate.txId }
    : { type: 'executed', txId: first.candidate.txId };
};

/**
 * Where a submitted funding transaction ended, together with the hashes
 * that replaced it from History (PR-30). They share one nonce, so the chain
 * runs at most one of them. Without a receipt for any of them, they are
 * known never to run only when History's replacements are all on the
 * record, the sender's confirmed nonce is past theirs, and a second read
 * finds no receipt for any of them; a read that fails waits.
 */
export async function resolveEarnFundingTxOutcome({
  state,
  readTx,
  readConfirmedNonce,
  syncReplacements,
  networkId,
}: {
  state: ISubmittedTx;
  readTx: (txId: string) => Promise<IEarnFundingTxRead>;
  // The sender's transaction count at a finalized block.
  readConfirmedNonce: () => Promise<number | undefined>;
  // serviceStaking.syncEarnFundingReplacements for the record's scope
  syncReplacements: () => Promise<{
    funding: IEarnFundingState | null;
    whole: boolean;
  }>;
  networkId?: string;
}): Promise<IEarnFundingTxOutcome> {
  const readAll = ({ txId, replacements }: ISubmittedTx) => {
    // Each hash read once: an EVM hash may come back in either case
    const seen = new Set<string>();
    const candidates: IEarnFundingReplacement[] = [
      { txId },
      ...(replacements ?? []),
    ].filter((candidate) => {
      const key = candidate.txId.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return Promise.all(
      candidates.map(
        async (candidate): Promise<IRead> => ({
          candidate,
          read: await readTx(candidate.txId).catch(
            (error: unknown): IEarnFundingTxRead => {
              defaultLogger.staking.page.workflowDiagnostic(
                {
                  flow: 'funding',
                  step: 'resolveEarnFundingTxOutcome',
                  reason: 'readTxFailed',
                  networkId,
                },
                error,
              );
              return 'unreadable';
            },
          ),
        }),
      ),
    );
  };
  const outcome = decide(await readAll(state));
  if (outcome) return outcome;
  // Before the send is ruled out, History is read again: a speed-up the
  // record missed would otherwise look like a send that never ran
  const synced = await syncReplacements().catch((error: unknown) => {
    defaultLogger.staking.page.workflowDiagnostic(
      {
        flow: 'funding',
        step: 'resolveEarnFundingTxOutcome',
        reason: 'syncReplacementsFailed',
        networkId,
      },
      error,
    );
    return undefined;
  });
  const funding = synced?.whole ? synced.funding : undefined;
  if (
    funding?.status !== 'submitted' ||
    funding.txId !== state.txId ||
    funding.nonce === undefined
  )
    return { type: 'pending' };
  const confirmed = await readConfirmedNonce().catch((error: unknown) => {
    defaultLogger.staking.page.workflowDiagnostic(
      {
        flow: 'funding',
        step: 'resolveEarnFundingTxOutcome',
        reason: 'readFinalizedNonceFailed',
        networkId,
      },
      error,
    );
    return undefined;
  });
  if (confirmed === undefined || confirmed <= funding.nonce)
    return { type: 'pending' };
  // A receipt can arrive between the first read and the nonce, and a read
  // the node could not answer may be the one that took the nonce
  const reads = await readAll(funding);
  return (
    decide(reads) ??
    (reads.every(({ read }) => read === 'pending')
      ? { type: 'nonceConsumed' }
      : { type: 'pending' })
  );
}
