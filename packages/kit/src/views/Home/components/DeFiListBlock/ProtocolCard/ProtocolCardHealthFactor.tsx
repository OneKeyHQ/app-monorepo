// Web only: the label is a real button, so the keyboard reaches the
// explanation. It stays outside the popover, which would remount it (and drop
// the focus) on first use.
import { useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Icon,
  Popover,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { formatHealthFactor, getHealthRisk } from './healthRisk';

const TABULAR_NUMS: ['tabular-nums'] = ['tabular-nums'];

// The number, behind a warning sign when it is low: color alone wouldn't say.
// Compact beside a chip's name, which needs the room.
export function HealthFactorValue({
  value,
  compact,
  isOnBar,
}: {
  value: number;
  compact?: boolean;
  isOnBar?: boolean;
}) {
  const risk = getHealthRisk(value);
  return (
    <XStack
      alignItems="center"
      gap={compact ? '$0.5' : '$1'}
      flexShrink={0}
      // Centered, the compact text sits 1px above the name's baseline.
      position="relative"
      top={compact ? 1 : 0}
    >
      {risk ? (
        <Icon
          name="ErrorSolid"
          size={compact ? '$3.5' : '$4'}
          color={risk.icon}
        />
      ) : null}
      <SizableText
        size={compact ? '$bodySmMedium' : '$bodyMdMedium'}
        color={(isOnBar ? risk?.textStrong : risk?.text) ?? '$textSuccess'}
        fontVariant={TABULAR_NUMS}
        numberOfLines={1}
      >
        {formatHealthFactor(value)}
      </SizableText>
    </XStack>
  );
}

export function ProtocolCardHealthFactor({ value }: { value: number }) {
  const intl = useIntl();
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const label = intl.formatMessage({ id: ETranslations.defi_health_factor });
  return (
    <XStack alignItems="center" gap="$2">
      <button
        ref={setAnchor}
        type="button"
        data-defi-card-hf=""
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((isOpen) => !isOpen)}
      >
        <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
          {label}
        </SizableText>
      </button>
      <HealthFactorValue value={value} />
      <Popover
        title={label}
        placement="top-start"
        open={open}
        onOpenChange={setOpen}
        webAnchorElement={anchor ?? undefined}
        renderTrigger={null}
        renderContent={
          <YStack p="$4">
            <SizableText size="$bodyMd">
              {intl.formatMessage({
                id: ETranslations.defi_health_factor__desc,
              })}
            </SizableText>
          </YStack>
        }
      />
    </XStack>
  );
}
