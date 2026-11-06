import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { overlayStore } from '@onekeyfe/react-native-native-overlay';
import { useNavigation } from '@react-navigation/core';

import {
  AndroidHaptics,
  Haptics,
  NavBackButton,
  NavCloseButton,
  SizableText,
  glassBarItem,
  useBackHandler,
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
// The header's left button as each platform draws it: iOS 26 takes a modal's left button from its own items, not
// headerLeft.
export function getHeaderLeftProps(button: ReactElement) {
  return platformEnv.isNativeIOS26Plus
    ? { unstable_headerLeftItems: () => [glassBarItem(button)] }
    : { headerLeft: () => button };
}

// A page pushed in place of the request goes back as its ‹ does. With a keyboard, Esc does; on the request it closes
// and rejects, as the modal already does, and a dialog or menu over the page takes Esc first. Android's back, the
// gesture or the key, does too (A2.1).
export function useInPlaceBack({
  isInPlace,
  goBack,
}: {
  isInPlace: boolean;
  goBack: () => void;
}) {
  useEffect(() => {
    if (platformEnv.isNative || !isInPlace || typeof document === 'undefined') {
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
        goBack();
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
  }, [goBack, isInPlace]);
  const handleBack = useCallback(() => {
    goBack();
    return true;
  }, [goBack]);
  useBackHandler(handleBack, platformEnv.isNativeAndroid && isInPlace);
}

export function useSignGuardDetails({
  model,
  isEnabled,
  isPastCheckLimit,
  allowance,
  origin,
  renderRequestTitle,
  pushedPage,
  requestKey,
}: {
  model: ISecurityCheckViewModel;
  isEnabled: boolean;
  // The request on screen; the next one in a row (T1.7) starts on itself, its details closed and not yet looked at.
  requestKey?: string;
  // Another page pushed in place of the request the same way (the network fee's choices), under its own title; depth 2
  // is a page pushed over that one (its custom fields).
  pushedPage?: { title: string; onBack: () => void; depth?: number };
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
  // After the risk's own reset, so the next request's closed details win.
  const [shownRequestKey, setShownRequestKey] = useState(requestKey);
  if (requestKey !== shownRequestKey) {
    setShownRequestKey(requestKey);
    setIsOpen(false);
    setHasLooked(false);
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
    if (platformEnv.isNativeAndroid) {
      // Android's own constant for a finding (A2.1); an older phone the nearest older one.
      Haptics.android(AndroidHaptics.Reject, AndroidHaptics.Long_Press);
    } else if (landedKind === 'critical') {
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
  // SignGuard's details come first; a pushed page shows when they are closed.
  const isPagePushed = Boolean(pushedPage) && !isDetailsOpen;
  const isInPlace = isDetailsOpen || isPagePushed;
  const pushedBackRef = useRef(pushedPage?.onBack);
  pushedBackRef.current = pushedPage?.onBack;
  const goBackInPlace = useCallback(() => {
    if (isDetailsOpen) {
      closeDetails();
    } else {
      pushedBackRef.current?.();
    }
  }, [closeDetails, isDetailsOpen]);

  useInPlaceBack({ isInPlace, goBack: goBackInPlace });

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
  if ((finding || pushedPage) && !hasHadFinding) {
    setHasHadFinding(true);
  }
  const pushedTitle = pushedPage?.title;
  let titleDepth = 0;
  if (isDetailsOpen) {
    titleDepth = 1;
  } else if (isPagePushed) {
    titleDepth = pushedPage?.depth ?? 1;
  }
  const headerProps = useMemo(() => {
    if (!isEnabled) {
      return undefined;
    }
    const mark = <SignGuardIcon width={119} height={20} />;
    const inPlaceTitle =
      isPagePushed && pushedTitle ? (
        <SizableText size="$headingLg">{pushedTitle}</SizableText>
      ) : (
        mark
      );
    // The title is always the same switch, so the site's shield and the change to SignGuard's mark both animate.
    const title = renderRequestTitle
      ? () => (
          <SignGuardPushTitle
            depth={titleDepth}
            request={renderRequestTitle(finding ? openDetails : undefined)}
            details={inPlaceTitle}
          />
        )
      : undefined;
    // The title sits centered over the site on every platform (web headers lean left by default).
    const titleAlign = title ? { headerTitleAlign: 'center' as const } : {};
    if (!finding && !hasHadFinding) {
      return title ? { headerTitle: title, ...titleAlign } : undefined;
    }
    const button = isInPlace ? (
      <NavBackButton onPress={goBackInPlace} />
    ) : (
      <NavCloseButton onPress={() => navigation.goBack()} />
    );
    return {
      ...titleAlign,
      headerTitle: title ?? (isInPlace ? () => inPlaceTitle : undefined),
      ...getHeaderLeftProps(button),
    };
  }, [
    isEnabled,
    renderRequestTitle,
    finding,
    hasHadFinding,
    isInPlace,
    isPagePushed,
    pushedTitle,
    titleDepth,
    openDetails,
    goBackInPlace,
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
