import { useCallback, useMemo, useState } from 'react';

import { useNavigation } from '@react-navigation/core';

import {
  NavBackButton,
  NavCloseButton,
  glassBarItem,
} from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import SignGuardIcon from '../SimilarAddressDialog/SignGuardIcon';

import { SignGuardDetails } from './SignGuardDetails';
import { getSignGuardFinding } from './signGuardFinding';

import type { ISignGuardFinding } from './signGuardFinding';
import type { ISecurityCheckViewModel } from '../SecurityCheckCard/securityCheckModel';

export type ISignGuardFooterState = {
  finding: ISignGuardFinding;
  isDetailsOpen: boolean;
  hasLooked: boolean;
  isStatementTicked: boolean;
  onOpenDetails: () => void;
};

// SignGuard's details open in place of the request, under its mark, with ‹ back to the request.
export function useSignGuardDetails({
  model,
  isEnabled,
}: {
  model: ISecurityCheckViewModel;
  isEnabled: boolean;
}) {
  const finding = useMemo(
    () => (isEnabled ? getSignGuardFinding(model) : undefined),
    [isEnabled, model],
  );
  const [isOpen, setIsOpen] = useState(false);
  const [hasLooked, setHasLooked] = useState(false);
  const [isStatementTicked, setIsStatementTicked] = useState(false);
  // A new risk is looked at, and accepted, afresh.
  const [riskKey, setRiskKey] = useState(model.acknowledgementKey);
  if (riskKey !== model.acknowledgementKey) {
    setRiskKey(model.acknowledgementKey);
    setIsOpen(false);
    setHasLooked(false);
    setIsStatementTicked(false);
  }

  const openDetails = useCallback(() => {
    setIsOpen(true);
    setHasLooked(true);
  }, []);
  const closeDetails = useCallback(() => setIsOpen(false), []);
  const isDetailsOpen = Boolean(finding) && isOpen;

  const footer = useMemo<ISignGuardFooterState | undefined>(
    () =>
      finding
        ? {
            finding,
            isDetailsOpen,
            hasLooked,
            isStatementTicked,
            onOpenDetails: openDetails,
          }
        : undefined,
    [finding, isDetailsOpen, hasLooked, isStatementTicked, openDetails],
  );
  const navigation = useNavigation();
  // Header options stay set once given, so a request with a finding always states its title and left button: the close
  // button comes back explicitly when the details close.
  const headerProps = useMemo(() => {
    if (!finding) {
      return undefined;
    }
    const button = isDetailsOpen ? (
      <NavBackButton onPress={closeDetails} />
    ) : (
      <NavCloseButton onPress={() => navigation.goBack()} />
    );
    return {
      headerTitle: isDetailsOpen
        ? () => <SignGuardIcon width={119} height={20} />
        : undefined,
      // iOS 26 draws a modal's left button from its own items, not headerLeft.
      ...(platformEnv.isNativeIOS26Plus
        ? { unstable_headerLeftItems: () => [glassBarItem(button)] }
        : { headerLeft: () => button }),
    };
  }, [finding, isDetailsOpen, closeDetails, navigation]);
  const details =
    finding && isDetailsOpen ? (
      <SignGuardDetails
        finding={finding}
        isStatementTicked={isStatementTicked}
        onStatementChange={setIsStatementTicked}
      />
    ) : null;

  return { footer, headerProps, details, isDetailsOpen };
}
