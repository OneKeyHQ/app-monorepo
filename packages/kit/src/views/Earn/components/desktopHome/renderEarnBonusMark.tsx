import { Icon, Stack, Tooltip } from '@onekeyhq/components';

type IEarnBadges = ReadonlyArray<{ tagKey?: string; tag: string }>;

// Older list responses supply translated labels without the original key.
export function hasEarnBadgeKeys(badges?: IEarnBadges) {
  return !!badges?.length && badges.every((badge) => Boolean(badge.tagKey));
}

export function renderEarnBonusMark(badges?: IEarnBadges) {
  const bonus = badges?.find((badge) => badge.tagKey === 'earn_bonus');
  if (!bonus) return null;
  return (
    <Tooltip
      renderContent={bonus.tag}
      renderTrigger={
        <Stack role="img" aria-label={bonus.tag}>
          <Icon name="StarSolid" size={14} color="$iconSuccess" />
        </Stack>
      }
    />
  );
}
