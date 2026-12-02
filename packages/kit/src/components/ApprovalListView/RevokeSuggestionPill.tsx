import { memo, useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Icon, SizableText, XStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalApprovalManagementRoutes } from '@onekeyhq/shared/src/routes/approvalManagement';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IContractApproval } from '@onekeyhq/shared/types/approval';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../hooks/useAppNavigation';
import { usePromiseResult } from '../../hooks/usePromiseResult';
import {
  useApprovalListAtom,
  useApprovalListStateAtom,
  useContractMapAtom,
  useTokenMapAtom,
} from '../../states/jotai/contexts/approvalList';

function RevokeSuggestionPill({
  accountId,
  networkId,
  indexedAccountId,
  riskyDelegationsCount,
  onViewDelegations,
}: {
  accountId: string;
  networkId: string;
  indexedAccountId?: string;
  // Counted for the whole account, matching the EIP-7702 tab.
  riskyDelegationsCount: number;
  onViewDelegations: () => void;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const [{ approvals, delegations }] = useApprovalListAtom();
  const [{ initialized }] = useApprovalListStateAtom();
  const [{ tokenMap }] = useTokenMapAtom();
  const [{ contractMap }] = useContractMapAtom();

  const { riskApprovals, warningApprovals } = useMemo(() => {
    const risk: IContractApproval[] = [];
    const warning: IContractApproval[] = [];
    approvals.forEach((approval) => {
      if (
        !networkUtils.isAllNetwork({ networkId }) &&
        approval.networkId !== networkId
      )
        return;
      if (approval.isRiskContract) {
        risk.push(approval);
      } else if (approval.isInactiveApproval) {
        warning.push(approval);
      }
    });
    return { riskApprovals: risk, warningApprovals: warning };
  }, [approvals, networkId]);

  const riskyNumber = riskApprovals.length + riskyDelegationsCount;
  const inactiveNumber = warningApprovals.length;

  const { result: shouldShow } = usePromiseResult(async () => {
    if (!initialized || (riskyNumber === 0 && inactiveNumber === 0)) {
      return false;
    }
    const [showInactive, showRisk] = await Promise.all([
      backgroundApiProxy.serviceApproval.shouldShowInactiveApprovalsAlert({
        accountId,
        networkId,
      }),
      backgroundApiProxy.serviceApproval.shouldShowRiskApprovalsAlert({
        accountId,
        networkId,
      }),
    ]);
    return (
      riskyDelegationsCount > 0 ||
      (showInactive && inactiveNumber > 0) ||
      (showRisk && riskyNumber > 0)
    );
  }, [
    initialized,
    accountId,
    networkId,
    riskyNumber,
    inactiveNumber,
    riskyDelegationsCount,
  ]);

  const handlePress = useCallback(() => {
    const tokenItems = [...riskApprovals, ...warningApprovals];
    if (tokenItems.length === 0) {
      onViewDelegations();
      return;
    }
    navigation.pushModal(EModalRoutes.ApprovalManagementModal, {
      screen: EModalApprovalManagementRoutes.RevokeSuggestion,
      params: {
        approvals: tokenItems,
        delegations: delegations.filter((d) => d.riskReason),
        contractMap,
        tokenMap,
        accountId,
        networkId,
        indexedAccountId,
      },
    });
  }, [
    navigation,
    delegations,
    riskApprovals,
    warningApprovals,
    contractMap,
    tokenMap,
    accountId,
    networkId,
    indexedAccountId,
    onViewDelegations,
  ]);

  if (
    (!shouldShow && !riskyDelegationsCount) ||
    (!riskyNumber && !inactiveNumber)
  ) {
    return null;
  }

  const isRisky = riskyNumber > 0;
  const summary = [
    isRisky
      ? intl.formatMessage(
          { id: ETranslations.approval__risky_count__msg },
          { number: riskyNumber },
        )
      : '',
    inactiveNumber > 0
      ? intl.formatMessage(
          { id: ETranslations.approval__unused_count__msg },
          { number: inactiveNumber },
        )
      : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <XStack
      testID="approval-list-revoke-suggestion-pill"
      alignItems="center"
      gap="$1"
      pl="$2"
      pr="$1"
      py="$1"
      borderRadius="$full"
      bg="$bgStrong"
      hoverStyle={{ bg: '$bgStrongHover' }}
      pressStyle={{ bg: '$bgStrongActive' }}
      onPress={handlePress}
      hitSlop={8}
      userSelect="none"
    >
      <Icon
        name="ShieldExclamationOutline"
        size="$4"
        // Risk is red, long-unused approvals are yellow.
        color={isRisky ? '$iconCritical' : '$iconCaution'}
      />
      <SizableText size="$bodySmMedium" color="$text">
        {summary}
      </SizableText>
      <Icon name="ChevronRightSmallOutline" size="$4" color="$iconSubdued" />
    </XStack>
  );
}

export default memo(RevokeSuggestionPill);
