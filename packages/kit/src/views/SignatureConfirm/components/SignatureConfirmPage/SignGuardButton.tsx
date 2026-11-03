import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { Icon, SizableText, XStack } from '@onekeyhq/components';
import type { IButtonProps, IKeyOfIcons } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

// "Checked" stays this long after SignGuard finds nothing, then the button reads as the action.
const CHECKED_MS = 400;

type ISignGuardButtonState =
  | 'checking'
  | 'checked'
  | 'ready'
  | 'sending'
  | 'blocked';

const LOOK: Record<
  ISignGuardButtonState,
  Pick<IButtonProps, 'bg' | 'color' | 'disabled' | 'opacity'>
> = {
  checking: { bg: '$bgStrong', color: '$textSubdued', disabled: true },
  checked: { bg: '$bgPrimary', color: '$textInverse' },
  ready: { bg: '$bgPrimary', color: '$textInverse' },
  sending: { bg: '$bgPrimary', color: '$textInverse' },
  blocked: { bg: '$bgDisabled', color: '$textSubdued', disabled: true },
};

const MARK: Partial<
  Record<
    ISignGuardButtonState,
    { name: IKeyOfIcons; color: IButtonProps['color']; opacity?: number }
  >
> = {
  checking: { name: 'ShieldOutline', color: '$iconSubdued' },
  // The checked shield says SignGuard looked, never that the request is safe.
  checked: {
    name: 'ShieldCheckDoneOutline',
    color: '$iconInverse',
    opacity: 0.64,
  },
};

function useSignGuardState({
  isChecking,
  isNothingFound,
  isSending,
  isBlocked,
}: {
  isChecking: boolean;
  isNothingFound: boolean;
  isSending: boolean;
  isBlocked: boolean;
}): ISignGuardButtonState {
  const [isShowingChecked, setIsShowingChecked] = useState(false);
  const wasChecking = useRef(isChecking);
  useEffect(() => {
    const finished = wasChecking.current && !isChecking;
    wasChecking.current = isChecking;
    if (!finished || !isNothingFound) {
      return undefined;
    }
    setIsShowingChecked(true);
    const timer = setTimeout(() => setIsShowingChecked(false), CHECKED_MS);
    return () => clearTimeout(timer);
  }, [isChecking, isNothingFound]);

  if (isSending) {
    return 'sending';
  }
  if (isChecking) {
    return 'checking';
  }
  if (isBlocked) {
    return 'blocked';
  }
  return isShowingChecked ? 'checked' : 'ready';
}

// The confirm button carries SignGuard's check: it waits while the check runs, says "Checked" for a moment when nothing is
// found, then reads as the action. It is the only button; ✕ in the header rejects.
export function useSignGuardButton({
  label,
  ...status
}: {
  label: string;
  isChecking: boolean;
  isNothingFound: boolean;
  isSending: boolean;
  isBlocked: boolean;
}): { buttonProps: IButtonProps; content: ReactNode } {
  const intl = useIntl();
  const state = useSignGuardState(status);
  const look = LOOK[state];
  const mark = MARK[state];

  let text = label;
  if (state === 'checking') {
    text = intl.formatMessage({ id: ETranslations.global_checking });
  } else if (state === 'checked') {
    text = intl.formatMessage({
      id: ETranslations.security_check_checked__title,
    });
  }

  return {
    buttonProps: {
      variant: 'primary',
      size: 'large',
      h: '$14',
      py: '$0',
      childrenAsText: false,
      loading: state === 'sending',
      // Waiting and blocked keep their own surface instead of the faded one.
      opacity: 1,
      ...look,
      'aria-label': text,
    },
    content: (
      <XStack gap="$2" alignItems="center">
        {mark ? (
          <Icon
            name={mark.name}
            size="$5"
            color={mark.color}
            opacity={mark.opacity}
          />
        ) : null}
        <SizableText size="$bodyLgMedium" color={look.color} numberOfLines={1}>
          {text}
        </SizableText>
      </XStack>
    ),
  };
}
