import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { overlayStore } from '@onekeyfe/react-native-native-overlay';
import { useNavigation } from '@react-navigation/core';

import {
  Haptics,
  NavBackButton,
  NavCloseButton,
  glassBarItem,
} from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import SignGuardIcon from '../SimilarAddressDialog/SignGuardIcon';

import {
  SignGuardDetails,
  SignGuardIncompleteDetails,
} from './SignGuardDetails';
import { getSignGuardFinding } from './signGuardFinding';
import { SignGuardPushTitle } from './SignGuardPush';

import type {
  ISignGuardAllowance,
  ISignGuardFinding,
} from './signGuardFinding';
import type { ISecurityCheckViewModel } from '../SecurityCheckCard/securityCheckModel';

export type ISignGuardFooterState = {
  finding: ISignGuardFinding;
  isDetailsOpen: boolean;
  hasLooked: boolean;
  isStatementTicked: boolean;
  goAheadSlot: TamaguiElement | null;
  onOpenDetails: () => void;
};

// SignGuard's details open in place of the request, under its mark, with ‹ back to the request.
export function useSignGuardDetails({
  model,
  isEnabled,
  isPastCheckLimit,
  allowance,
  origin,
  renderRequestTitle,
}: {
  model: ISecurityCheckViewModel;
  isEnabled: boolean;
  // The request's own title in the header; the details put SignGuard's mark there instead. It gets the way to open the
  // details while there is a finding to open.
  renderRequestTitle?: (openDetails?: () => void) => ReactNode;
  // The check ran past its limit; a request that gives away the power to spend then asks for a look and a hold.
  isPastCheckLimit: boolean;
  allowance?: ISignGuardAllowance;
  origin?: string;
}) {
  const riskFinding = useMemo(
    () => (isEnabled ? getSignGuardFinding(model) : undefined),
    [isEnabled, model],
  );
  const isIncompleteNow = Boolean(
    isEnabled &&
    !riskFinding &&
    allowance &&
    isPastCheckLimit &&
    model.isPending,
  );
  const [isOpen, setIsOpen] = useState(false);
  // Opened while the check ran, the details stay when it finishes, so its result lands in place.
  const [isIncompleteKept, setIsIncompleteKept] = useState(false);
  if (isIncompleteNow && isOpen && !isIncompleteKept) {
    setIsIncompleteKept(true);
  } else if (!isOpen && isIncompleteKept) {
    setIsIncompleteKept(false);
  }
  const finding = useMemo<ISignGuardFinding | undefined>(() => {
    if (riskFinding) {
      return riskFinding;
    }
    return isIncompleteNow || isIncompleteKept
      ? { kind: 'incomplete', findings: [], allowance }
      : undefined;
  }, [allowance, isIncompleteKept, isIncompleteNow, riskFinding]);
  const [hasLooked, setHasLooked] = useState(false);
  const [isStatementTicked, setIsStatementTicked] = useState(false);
  // A new risk is looked at, and accepted, afresh; a check that ends without one keeps the look. One that lands while the
  // details are open lands in place, and counts as looked at only because it is on screen.
  const [riskKey, setRiskKey] = useState(model.riskKey);
  if (riskKey !== model.riskKey) {
    setRiskKey(model.riskKey);
    setHasLooked(isOpen);
    setIsStatementTicked(false);
  }

  // A finding lands with its haptic, once for each new risk.
  const [feltRiskKey, setFeltRiskKey] = useState<string>();
  const landedKind = finding?.kind;
  useEffect(() => {
    // An unfinished check found nothing: it lands without a haptic.
    if (
      !landedKind ||
      landedKind === 'incomplete' ||
      feltRiskKey === model.riskKey
    ) {
      return;
    }
    setFeltRiskKey(model.riskKey);
    if (landedKind === 'critical') {
      Haptics.error();
    } else {
      Haptics.warning();
    }
  }, [feltRiskKey, landedKind, model.riskKey]);

  const openDetails = useCallback(() => {
    setIsOpen(true);
    setHasLooked(true);
  }, []);
  const closeDetails = useCallback(() => setIsOpen(false), []);
  const isDetailsOpen = Boolean(finding) && isOpen;

  // With a keyboard, Esc on the details goes back to the request, as ‹ does; on the request it closes and rejects, as the
  // modal already does. A dialog or menu over the details takes Esc first.
  useEffect(() => {
    if (
      platformEnv.isNative ||
      !isDetailsOpen ||
      typeof document === 'undefined'
    ) {
      return undefined;
    }
    const handleKey = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.isComposing ||
        overlayStore.resolveBack().kind !== 'pass'
      ) {
        return;
      }
      // Kept from the modal, whose own Esc would close the request.
      event.stopPropagation();
      if (event.type === 'keyup') {
        closeDetails();
      }
    };
    // On the document, ahead of the modal's own listener on the window: the window's listeners lose their capture flag
    // to the app's resize wrapper, so a capture there would run after the modal's.
    document.addEventListener('keydown', handleKey, true);
    document.addEventListener('keyup', handleKey, true);
    return () => {
      document.removeEventListener('keydown', handleKey, true);
      document.removeEventListener('keyup', handleKey, true);
    };
  }, [closeDetails, isDetailsOpen]);

  // With a mouse and a keyboard, the details keep a malicious site's way ahead after the statement.
  const [goAheadSlot, setGoAheadSlot] = useState<TamaguiElement | null>(null);
  const footer = useMemo<ISignGuardFooterState | undefined>(
    () =>
      finding
        ? {
            finding,
            isDetailsOpen,
            hasLooked,
            isStatementTicked,
            goAheadSlot: isDetailsOpen ? goAheadSlot : null,
            onOpenDetails: openDetails,
          }
        : undefined,
    [
      finding,
      isDetailsOpen,
      hasLooked,
      isStatementTicked,
      goAheadSlot,
      openDetails,
    ],
  );
  const navigation = useNavigation();
  // Header options stay set once given, so once a request has had a finding it always states its title and left button:
  // the close button comes back explicitly when the details close, or when the finding goes away (a check run again).
  const [hasHadFinding, setHasHadFinding] = useState(false);
  if (finding && !hasHadFinding) {
    setHasHadFinding(true);
  }
  const headerProps = useMemo(() => {
    if (!isEnabled) {
      return undefined;
    }
    const mark = <SignGuardIcon width={119} height={20} />;
    // The title is always the same switch, so the site's shield and the change to SignGuard's mark both animate.
    const title = renderRequestTitle
      ? () => (
          <SignGuardPushTitle
            isDetailsOpen={isDetailsOpen}
            request={renderRequestTitle(finding ? openDetails : undefined)}
            details={mark}
          />
        )
      : undefined;
    // The title sits centered over the site on every platform (web headers lean left by default).
    const titleAlign = title ? { headerTitleAlign: 'center' as const } : {};
    if (!finding && !hasHadFinding) {
      return title ? { headerTitle: title, ...titleAlign } : undefined;
    }
    const button = isDetailsOpen ? (
      <NavBackButton onPress={closeDetails} />
    ) : (
      <NavCloseButton onPress={() => navigation.goBack()} />
    );
    return {
      ...titleAlign,
      headerTitle: title ?? (isDetailsOpen ? () => mark : undefined),
      // iOS 26 draws a modal's left button from its own items, not headerLeft.
      ...(platformEnv.isNativeIOS26Plus
        ? { unstable_headerLeftItems: () => [glassBarItem(button)] }
        : { headerLeft: () => button }),
    };
  }, [
    isEnabled,
    renderRequestTitle,
    finding,
    hasHadFinding,
    isDetailsOpen,
    openDetails,
    closeDetails,
    navigation,
  ]);
  let details = null;
  if (finding && isDetailsOpen) {
    details =
      finding.kind === 'incomplete' ? (
        <SignGuardIncompleteDetails
          model={model}
          origin={origin}
          allowance={finding.allowance}
        />
      ) : (
        <SignGuardDetails
          finding={finding}
          isStatementTicked={isStatementTicked}
          onStatementChange={setIsStatementTicked}
          goAheadSlotRef={platformEnv.isNative ? undefined : setGoAheadSlot}
        />
      );
  }

  return { footer, headerProps, details, isDetailsOpen };
}
