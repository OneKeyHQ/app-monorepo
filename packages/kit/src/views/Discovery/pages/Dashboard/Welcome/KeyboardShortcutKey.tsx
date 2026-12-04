import { SizableText, Stack } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

interface IKeyboardShortcutKeyProps {
  label: string;
}

export function KeyboardShortcutKey({ label }: IKeyboardShortcutKeyProps) {
  return (
    <Stack
      bg="$bgStrong"
      borderRadius="$1"
      px="$0.5"
      minWidth="$4"
      h="$4"
      alignItems="center"
      justifyContent="center"
    >
      <SizableText
        color="$textSubdued"
        size="$headingXs"
        userSelect={platformEnv.isDesktop ? 'none' : undefined}
      >
        {label}
      </SizableText>
    </Stack>
  );
}
