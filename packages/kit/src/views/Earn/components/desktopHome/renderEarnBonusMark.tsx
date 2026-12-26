import { Icon, Stack, Tooltip } from '@onekeyhq/components';

type IEarnBadges = ReadonlyArray<{ tagKey?: string; tag: string }>;

export function renderEarnBonusMark(badges?: IEarnBadges) {
  const bonus = badges?.find((badge) => badge.tagKey === 'earn_bonus');
  if (!bonus) return null;
  return (
    <Tooltip
      renderContent={bonus.tag}
      renderTrigger={
        <Stack role="img" aria-label={bonus.tag}>
          <Icon name="Ai2StarSolid" size="$4" color="$iconSuccess" />
        </Stack>
      }
    />
  );
}
