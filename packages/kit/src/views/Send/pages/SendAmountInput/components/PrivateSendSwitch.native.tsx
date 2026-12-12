import {
  ESwitchSize,
  SizableText,
  Stack,
  Switch,
  XStack,
} from '@onekeyhq/components';

import type { IPrivateSendSwitchProps } from './PrivateSendSwitch.types';

// The private send switch on the amount card. The row is the control: a
// native switch flipped by the finger got reset by its own controlled-value
// check (iOS 26), so the switch only mirrors the mode. Screen readers get
// the row as one labelled switch; the mirror is hidden from them.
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
      accessible
      role="switch"
      aria-label={label}
      aria-checked={checked}
      // The 24pt row → a 44pt target
      hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
      onPress={() => onChange(!checked)}
    >
      <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
        {label}
      </SizableText>
      <Stack
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Switch
          testID="send-private-mode-switch"
          size={ESwitchSize.small}
          value={checked}
        />
      </Stack>
    </XStack>
  );
}
