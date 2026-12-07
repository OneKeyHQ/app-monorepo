import { useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';

import {
  CaptureEventType,
  CaptureProtection,
} from '@onekeyfe/react-native-capture-protection';
import { debounce } from 'lodash';
import { useIntl } from 'react-intl';

import { Dialog, Icon, SizableText, Stack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import type { IntlShape } from 'react-intl';

type IRecoveryPhraseProtectedDialogType =
  | 'recoveryPhrase'
  | 'sensitiveInformation';

type IUseRecoveryPhraseProtectedOptions = {
  dialogType?: IRecoveryPhraseProtectedDialogType;
  enabled?: boolean;
};

export type ICaptureProtectionStatus =
  | 'idle'
  | 'pending'
  | 'active'
  | 'failed'
  | 'unsupported';

export type IUseRecoveryPhraseProtectedResult = {
  status: ICaptureProtectionStatus;
};

const showRecoveryPhraseProtectedDialog = (
  intl: IntlShape,
  dialogType: IRecoveryPhraseProtectedDialogType,
) => {
  const isRecoveryPhrase = dialogType === 'recoveryPhrase';
  Dialog.confirm({
    title: intl.formatMessage({
      id: isRecoveryPhrase
        ? ETranslations.recovery_phrase_screenshot_protected_title
        : ETranslations.sensitive_information_screenshot_protected__title,
    }),
    description: intl.formatMessage(
      {
        id: isRecoveryPhrase
          ? ETranslations.recovery_phrase_screenshot_protected_desc
          : ETranslations.sensitive_information_screenshot_protected__desc,
      },
      {
        tag: (chunks) =>
          (
            <SizableText color="$textCritical" size="$bodyLgMedium">
              {chunks}
            </SizableText>
          ) as unknown as string,
      },
    ),
    onConfirmText: intl.formatMessage({
      id: ETranslations.global_got_it,
    }),
    renderContent: (
      <YStack
        bg="$bgSubdued"
        borderColor="$borderSubdued"
        borderWidth="$px"
        borderRadius="$3"
        py="$5"
        ai="center"
        jc="center"
      >
        <Icon
          name="ImageWaveSolid"
          size="$6"
          color="$iconDisabled"
          position="absolute"
          top="$2"
          right="$2"
        />
        <YStack
          w={120}
          h={228}
          borderColor="$neutral3"
          borderWidth={3}
          borderRadius="$4"
          shadowColor="rgba(0, 0, 0, 0.1)"
          shadowOffset={{ width: 0, height: 2 }}
          shadowOpacity={1}
          shadowRadius={4}
          elevation={2}
          overflow="hidden"
        >
          <YStack
            flex={1}
            p="$3"
            pb={5}
            borderWidth={1}
            borderRadius="$3"
            overflow="hidden"
            borderColor="$border"
            justifyContent="flex-end"
            alignItems="center"
            bg="rgba(0, 0, 0, 0.9)"
          >
            <Stack
              h="$1"
              w={50}
              bg="rgba(255, 255, 255, 0.95)"
              borderRadius={14}
            />
          </YStack>
        </YStack>
      </YStack>
    ),
  });
};

// CaptureProtection is a process-wide native singleton while its React consumers
// nest: pushing KeyTagBackupDotMap on top of the enter-phrase page keeps that
// page (and its PhaseInputArea) mounted underneath, so two consumers are live at
// once. Everything below the hook is therefore module-level and ref-counted —
// the native prevent/allow pair, the capture listener, and the warning dialog's
// timer/debounce. Per-consumer listeners would each fire on one screenshot and
// stack a dialog per mounted consumer.
// Each entry is the owning hook's own ref, so the registry always reads the
// latest intl + dialogType without ever needing to re-register.
type IProtectionConsumer = MutableRefObject<() => void>;

let consumers: IProtectionConsumer[] = [];
let captureListener: { remove: () => void } | undefined;
let protectionStatus: ICaptureProtectionStatus = 'idle';
let protectionGeneration = 0;
const statusListeners = new Set<(status: ICaptureProtectionStatus) => void>();

const setProtectionStatus = (next: ICaptureProtectionStatus) => {
  if (protectionStatus === next) {
    return;
  }
  protectionStatus = next;
  statusListeners.forEach((listener) => listener(next));
};

// A capture event can fire several times in a burst (screenshot + the recording
// state change), so settle before showing anything.
const CAPTURE_SETTLE_MS = 700;

// The topmost consumer is the last one mounted, and it owns the screen the user
// is actually looking at — so its copy (recoveryPhrase vs sensitiveInformation)
// is the one to show.
const debouncedShow = debounce(() => {
  consumers[consumers.length - 1]?.current();
}, CAPTURE_SETTLE_MS);

const handleCaptureEvent = (eventType: CaptureEventType) => {
  if (
    eventType === CaptureEventType.CAPTURED ||
    eventType === CaptureEventType.RECORDING
  ) {
    debouncedShow();
  }
};

const registerConsumer = (consumer: IProtectionConsumer) => {
  consumers.push(consumer);
  if (consumers.length === 1) {
    protectionGeneration += 1;
    const gen = protectionGeneration;
    setProtectionStatus('pending');
    captureListener = CaptureProtection.addListener(handleCaptureEvent);
    void Promise.resolve(CaptureProtection.prevent()).then(
      () => {
        if (protectionGeneration === gen && consumers.length > 0) {
          setProtectionStatus('active');
        }
      },
      () => {
        if (protectionGeneration === gen && consumers.length > 0) {
          setProtectionStatus('failed');
        }
      },
    );
  }
};

const unregisterConsumer = (consumer: IProtectionConsumer) => {
  consumers = consumers.filter((item) => item !== consumer);
  if (consumers.length > 0) {
    return;
  }
  protectionGeneration += 1;
  setProtectionStatus('idle');
  debouncedShow.cancel();
  void Promise.resolve(CaptureProtection.allow()).catch(() => undefined);
  captureListener?.remove();
  captureListener = undefined;
};

export const useRecoveryPhraseProtected = ({
  dialogType = 'recoveryPhrase',
  enabled = true,
}: IUseRecoveryPhraseProtectedOptions = {}): IUseRecoveryPhraseProtectedResult => {
  const intl = useIntl();
  const [status, setStatus] = useState<ICaptureProtectionStatus>(() => {
    if (!enabled) {
      return 'idle';
    }
    return consumers.length > 0 ? protectionStatus : 'pending';
  });
  // Held in a ref so a new intl identity or a changed dialogType never churns
  // the registration — re-registering would momentarily drop the count to zero
  // and release protection while the phrase is still on screen.
  const showRef = useRef<() => void>(() => {});
  showRef.current = () => showRecoveryPhraseProtectedDialog(intl, dialogType);

  useEffect(() => {
    if (!enabled) {
      setStatus('idle');
      return;
    }
    statusListeners.add(setStatus);
    registerConsumer(showRef);
    setStatus(protectionStatus);
    return () => {
      statusListeners.delete(setStatus);
      unregisterConsumer(showRef);
    };
  }, [enabled, showRef]);

  // Synchronously report 'pending' on the first render when `enabled` flips
  // false -> true (before useEffect fires) so sensitive views never mount
  // unprotected during the transition frame.
  let effectiveStatus: ICaptureProtectionStatus;
  if (!enabled) {
    effectiveStatus = 'idle';
  } else if (status === 'idle') {
    effectiveStatus = 'pending';
  } else {
    effectiveStatus = status;
  }

  return { status: effectiveStatus };
};
