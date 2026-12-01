import { AccountSelectorRewardPill } from './AccountSelectorRewardPill';

export function AccountSelectorTriggerRewardCenter({
  num,
  linkNetworkId,
}: {
  num: number;
  linkNetworkId?: string;
  // The trigger has a single, compact look. Kept for its caller.
  compact?: boolean;
}) {
  return <AccountSelectorRewardPill num={num} linkNetworkId={linkNetworkId} />;
}
