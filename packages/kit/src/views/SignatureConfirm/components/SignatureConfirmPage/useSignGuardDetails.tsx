import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { overlayStore } from '@onekeyfe/react-native-native-overlay';
import { useNavigation } from '@react-navigation/core';
import { useIntl } from 'react-intl';
import { AccessibilityInfo } from 'react-native';

import {
  AndroidHaptics,
  Haptics,
  SizableText,
  glassBarItem,
  useBackHandler,
} from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import SignGuardIcon from '../SimilarAddressDialog/SignGuardIcon';

import {
  SignGuardDetails,
  SignGuardIncompleteDetails,
} from './SignGuardDetails';
import {
  getSignGuardButtonTitle,
  getSignGuardFinding,
  withAddressRisk,
} from './signGuardFinding';
import { SignGuardHeaderLeftButton, SignGuardPushTitle } from './SignGuardPush';

import type {
  ISignGuardAllowance,
  ISignGuardFinding,
  ISignGuardGoAhead,
} from './signGuardFinding';
import type { ISignatureConfirmAddressRisk } from '../../pageModel/signatureConfirmPageModel';
import type { ISecurityCheckViewModel } from '../SecurityCheckCard/securityCheckModel';

export type ISignGuardFooterState = {
  finding: ISignGuardFinding;
  isDetailsOpen: boolean;
  hasLooked: boolean;
  isStatementTicked: boolean;
  goAheadSlot: TamaguiElement | null;
  // On a phone, the footer hands the details what their hold under the statement confirms with.
  setGoAhead?: (goAhead: ISignGuardGoAhead | null) => void;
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

const ANNOUNCER_ID = 'sign-guard-announcer';

// A screen reader hears a finding land. iOS has no live regions and React Native Web's announce does nothing, so on the
// web the words go to a polite live region of the page's own, kept out of sight.
function announce(text: string) {
  if (platformEnv.isNative) {
    AccessibilityInfo.announceForAccessibility(text);
    return;
  }
  if (typeof document === 'undefined') {
    return;
  }
  let region = document.getElementById(ANNOUNCER_ID);
  if (!region) {
    region = document.createElement('div');
    region.id = ANNOUNCER_ID;
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    Object.assign(region.style, {
      position: 'absolute',
      width: '1px',
      height: '1px',
      margin: '-1px',
      padding: '0',
      border: '0',
      overflow: 'hidden',
      clipPath: 'inset(50%)',
      whiteSpace: 'nowrap',
    });
    document.body.appendChild(region);
  }
  // The same words twice in a row are read again only after the region is emptied.
  region.textContent = '';
  const target = region;
  setTimeout(() => {
    target.textContent = text;
  }, 100);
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
  isWide,
  warningTitle,
  addressRisk,
}: {
  model: ISecurityCheckViewModel;
  isEnabled: boolean;
  // In the desktop modal, the title leans left as the window's other titles.
  isWide?: boolean;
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
  // What the button calls a warning whose own title is too long, when the request says what it is (T5.12).
  warningTitle?: string;
  // The address the server flags the request for: a warning names it and its details show it.
  addressRisk?: ISignatureConfirmAddressRisk;
}) {
  const riskFinding = useMemo(() => {
    // A site that isn't verified, and nothing else: named for the site below, not as a warning (S2.17).
    if (!isEnabled || model.isSiteUnverifiedOnly) {
      return undefined;
    }
    const found = getSignGuardFinding(model);
    if (found?.kind === 'warning' && addressRisk) {
      return withAddressRisk(found, addressRisk);
    }
    return found?.kind === 'warning' && warningTitle
      ? { ...found, fallbackTitle: warningTitle }
      : found;
  }, [addressRisk, isEnabled, model, warningTitle]);
  // A site check that didn't answer stays unfinished, from the moment it gives up (S2.15).
  const isIncompleteNow = Boolean(
    isEnabled &&
    !riskFinding &&
    allowance &&
    ((isPastCheckLimit && model.isPending) || model.isSiteUnanswered),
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
    if (isEnabled && model.isSiteUnverifiedOnly) {
      return {
        kind: 'incomplete',
        findings: [],
        allowance,
        isSiteUnverified: true,
      };
    }
    if (!isIncompleteNow && !isIncompleteKept) {
      return undefined;
    }
    return {
      kind: 'incomplete',
      findings: [],
      allowance,
      ...(model.isSiteUnanswered ? { isSiteUnanswered: true } : {}),
    };
  }, [
    allowance,
    isEnabled,
    isIncompleteKept,
    isIncompleteNow,
    model.isSiteUnanswered,
    model.isSiteUnverifiedOnly,
    riskFinding,
  ]);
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

  // A finding lands with its haptic, and a screen reader reads what the button now says, once for each new risk.
  const intl = useIntl();
  const [feltRiskKey, setFeltRiskKey] = useState<string>();
  const landedKind = finding?.kind;
  useEffect(() => {
    // An unfinished check found nothing: it lands without a haptic. A site that isn't verified is still read out, as
    // the button now names it, but with no haptic either: nothing was found.
    const isSiteUnverified = Boolean(finding?.isSiteUnverified);
    if (
      !finding ||
      !landedKind ||
      (landedKind === 'incomplete' && !isSiteUnverified) ||
      feltRiskKey === model.riskKey
    ) {
      return;
    }
    setFeltRiskKey(model.riskKey);
    if (isSiteUnverified) {
      announce(
        intl.formatMessage({
          id: ETranslations.sign_guard_unverified_site__title,
        }),
      );
      return;
    }
    announce(
      getSignGuardButtonTitle(
        finding,
        intl.formatMessage({
          id: ETranslations.dapp_connect_security_checks_risk_review_required__title,
        }),
      ),
    );
    if (platformEnv.isNativeAndroid) {
      // Android's own constant for a finding (A2.1); an older phone the nearest older one.
      Haptics.android(AndroidHaptics.Reject, AndroidHaptics.Long_Press);
    } else if (landedKind === 'critical') {
      Haptics.error();
    } else {
      Haptics.warning();
    }
  }, [feltRiskKey, finding, intl, landedKind, model.riskKey]);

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
  // On a phone too, right under the statement and scrolling with it; the footer keeps only Reject. The request's own
  // actions say what confirms it and whether anything else blocks it.
  const goAheadHeldRef = useRef<(() => void) | undefined>(undefined);
  const [goAhead, setGoAheadState] = useState<Omit<
    ISignGuardGoAhead,
    'onHeld'
  > | null>(null);
  const setGoAhead = useCallback((next: ISignGuardGoAhead | null) => {
    goAheadHeldRef.current = next?.onHeld;
    setGoAheadState((current) => {
      if (!next) {
        return null;
      }
      return current?.holdMs === next.holdMs &&
        current.isBlocked === next.isBlocked &&
        current.reason === next.reason
        ? current
        : {
            holdMs: next.holdMs,
            isBlocked: next.isBlocked,
            reason: next.reason,
          };
    });
  }, []);
  const onGoAheadHeld = useCallback(() => goAheadHeldRef.current?.(), []);
  const footer = useMemo<ISignGuardFooterState | undefined>(
    () =>
      finding
        ? {
            finding,
            isDetailsOpen,
            hasLooked,
            isStatementTicked,
            goAheadSlot: isDetailsOpen ? goAheadSlot : null,
            setGoAhead: platformEnv.isNative ? setGoAhead : undefined,
            onOpenDetails: openDetails,
          }
        : undefined,
    [
      finding,
      isDetailsOpen,
      hasLooked,
      isStatementTicked,
      goAheadSlot,
      setGoAhead,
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
    // The product's name, the same in every language.
    const mark = (
      <SignGuardIcon
        width={119}
        height={20}
        accessible
        accessibilityLabel="SignGuard"
        aria-label="SignGuard"
      />
    );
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
            isWide={isWide}
          />
        )
      : undefined;
    // The title sits centered over the site on the phone and in narrow windows (web headers lean left by default); in
    // the desktop modal it leans left, as the window's other titles.
    const titleAlign = title
      ? { headerTitleAlign: isWide ? ('left' as const) : ('center' as const) }
      : {};
    if (!finding && !hasHadFinding) {
      return title ? { headerTitle: title, ...titleAlign } : undefined;
    }
    const button = (
      <SignGuardHeaderLeftButton
        isBack={isInPlace}
        backLabel={intl.formatMessage({ id: ETranslations.global_back })}
        closeLabel={intl.formatMessage({ id: ETranslations.global_close })}
        onBack={goBackInPlace}
        onClose={() => navigation.goBack()}
      />
    );
    return {
      ...titleAlign,
      headerTitle: title ?? (isInPlace ? () => inPlaceTitle : undefined),
      ...getHeaderLeftProps(button),
    };
  }, [
    isEnabled,
    renderRequestTitle,
    isWide,
    finding,
    hasHadFinding,
    isInPlace,
    isPagePushed,
    pushedTitle,
    titleDepth,
    openDetails,
    goBackInPlace,
    navigation,
    intl,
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
          model={model}
          origin={origin}
          addressRisk={addressRisk}
          allowance={allowance}
          goAhead={goAhead ? { ...goAhead, onHeld: onGoAheadHeld } : undefined}
          isStatementTicked={isStatementTicked}
          onStatementChange={setIsStatementTicked}
          goAheadSlotRef={platformEnv.isNative ? undefined : setGoAheadSlot}
        />
      );
  }

  return { footer, headerProps, details, isDetailsOpen };
}
