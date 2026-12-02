import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { usePrimeGiftClaimSourcePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/prime';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IPrimeGiftAnalyticsSource } from '@onekeyhq/shared/src/logger/scopes/prime/scenes/subscription';
import type { IPrimeGiftDiscoveryChannel } from '@onekeyhq/shared/types/prime/primeGiftTypes';

import {
  getPrimeGiftDiscoveryOptions,
  resolvePrimeGiftDiscoveryOptionSet,
} from './primeGiftClaimSource';

/**
 * Step 3 "where did you first hear about OneKey" question of the Pro 2 Prime
 * gift claim. Shown once per OneKey ID: after an answer is submitted, later
 * claims on the same account skip the question and reuse that answer.
 */
export function usePrimeGiftClaimSource({
  source,
  onekeyUserId,
  isClaimable,
}: {
  source: IPrimeGiftAnalyticsSource;
  onekeyUserId?: string;
  // Device verified, eligible, and a redemption code is in hand.
  isClaimable: boolean;
}) {
  const intl = useIntl();
  const optionSet = resolvePrimeGiftDiscoveryOptionSet(intl.locale);
  // Shuffled once per option set while the page stays mounted, so the order
  // never jumps after a tap.
  const options = useMemo(
    () => getPrimeGiftDiscoveryOptions(optionSet),
    [optionSet],
  );
  const [answers, setAnswers] = usePrimeGiftClaimSourcePersistAtom();
  const storedChannel = onekeyUserId
    ? answers[onekeyUserId]?.discoveryChannel
    : undefined;
  const [selection, setSelection] = useState<{
    onekeyUserId: string;
    discoveryChannel: IPrimeGiftDiscoveryChannel;
  }>();
  const selectedChannel =
    onekeyUserId && selection?.onekeyUserId === onekeyUserId
      ? selection.discoveryChannel
      : undefined;
  // Answering in this visit persists the answer; keep the question visible
  // with the selection instead of hiding it on the next render.
  const isQuestionVisible = Boolean(
    isClaimable && onekeyUserId && (selectedChannel || !storedChannel),
  );
  const isAnswered = Boolean(selectedChannel || storedChannel);

  const shownKeyRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!isQuestionVisible || !onekeyUserId) return;
    const key = `${onekeyUserId}:${optionSet}`;
    if (shownKeyRef.current === key) return;
    shownKeyRef.current = key;
    defaultLogger.prime.subscription.primeClaimSourceShown({
      entry: source,
      optionSet,
    });
  }, [isQuestionVisible, onekeyUserId, optionSet, source]);

  const select = useCallback(
    (discoveryChannel: IPrimeGiftDiscoveryChannel) => {
      if (!onekeyUserId) return;
      setSelection({ onekeyUserId, discoveryChannel });
    },
    [onekeyUserId],
  );

  const submittedKeyRef = useRef<string | undefined>(undefined);
  /**
   * Commits the answer when the user presses claim or first reveals the
   * redemption code. Returns `ok: false` while the question still needs an
   * answer; otherwise the answer to attach to the claim.
   */
  const submit = useCallback(
    (
      trigger: 'claim' | 'viewCode',
    ):
      | { ok: true; discoveryChannel?: IPrimeGiftDiscoveryChannel }
      | { ok: false } => {
      if (!selectedChannel || !onekeyUserId) {
        if (isQuestionVisible) return { ok: false };
        return { ok: true, discoveryChannel: storedChannel };
      }
      // Revealing the code, then claiming, or retrying a failed claim keeps
      // one submission per answer.
      const key = `${onekeyUserId}:${selectedChannel}`;
      if (submittedKeyRef.current !== key) {
        submittedKeyRef.current = key;
        defaultLogger.prime.subscription.primeClaimSourceSubmitted({
          source: selectedChannel,
          position: options.indexOf(selectedChannel) + 1,
          optionSet,
          entry: source,
          trigger,
        });
        void setAnswers((current) => ({
          ...current,
          [onekeyUserId]: { discoveryChannel: selectedChannel },
        }));
      }
      return { ok: true, discoveryChannel: selectedChannel };
    },
    [
      selectedChannel,
      onekeyUserId,
      isQuestionVisible,
      storedChannel,
      source,
      optionSet,
      options,
      setAnswers,
    ],
  );

  return {
    optionSet,
    options,
    isQuestionVisible,
    isAnswered,
    // This OneKey ID answered before, so the question will be skipped.
    hasStoredAnswer: Boolean(storedChannel),
    selectedChannel,
    select,
    submit,
  };
}
