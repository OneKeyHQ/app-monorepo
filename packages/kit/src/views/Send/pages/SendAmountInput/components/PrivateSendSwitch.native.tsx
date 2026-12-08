import {
  ESwitchSize,
  NATIVE_HIT_SLOP,
  SizableText,
  Stack,
  Switch,
  XStack,
} from '@onekeyhq/components';

import type { IPrivateSendSwitchProps } from './PrivateSendSwitch.types';

// The private send switch on the amount card. The row is the control: a
// native switch flipped by the finger got reset by its own controlled-value
// check (iOS 26), so the switch only mirrors the mode.
export function PrivateSendSwitch({
  checked,
  label,
  onChange,
}: IPrivateSendSwitchProps) {
  return (
    <XStack
      alignItems="center"
      gap="$2"
      ml="$2"
      flexShrink={0}
      role="switch"
      aria-checked={checked}
      hitSlop={NATIVE_HIT_SLOP}
      onPress={() => onChange(!checked)}
    >
      <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
        {label}
      </SizableText>
      <Stack pointerEvents="none">
        <Switch
          testID="send-private-mode-switch"
          size={ESwitchSize.small}
          value={checked}
        />
      </Stack>
    </XStack>
  );
}
