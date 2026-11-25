import { memo, useCallback, useRef } from 'react';

import { useIntl } from 'react-intl';

import type {
  IDialogInstance,
  IStackProps,
  IYStackProps,
} from '@onekeyhq/components';
import { DashText, Icon, XStack, YStack } from '@onekeyhq/components';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { showResourceDetailsDialog } from '@onekeyhq/kit/src/components/Resource';
import {
  useSendSelectedFeeInfoAtom,
  useTronResourceRentalInfoAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { listItemPressStyle } from '@onekeyhq/shared/src/style';

import { SignatureConfirmItem } from '../../SignatureConfirmItem';
import {
  SignatureConfirmRow,
  SignatureConfirmValueText,
  useSignatureConfirmValueAlign,
} from '../../SignatureConfirmPage/SignatureConfirmRow';

import ResourceRental from './ResourceRental';

type ITronResourcesProps = {
  accountId: string;
  networkId: string;
  unsignedTxs: IUnsignedTxPro[];
};

// Stands in for the energy amount, to tell its half of the words from the bandwidth's.
const ENERGY_MARK = '{energy}';

// The energy and bandwidth a single Tron transaction takes, and the dialog that says what they are. Nothing for other
// chains, or for several transactions at once.
function useTronResources({
  accountId,
  networkId,
  unsignedTxs,
}: ITronResourcesProps) {
  const intl = useIntl();
  const [selectedFeeInfo] = useSendSelectedFeeInfoAtom();
  const feeTron = selectedFeeInfo?.feeInfos?.[0]?.feeInfo?.feeTron;

  const resourceDialogInstance = useRef<IDialogInstance | null>(null);
  const openDetails = useCallback(() => {
    if (resourceDialogInstance?.current) {
      return;
    }
    resourceDialogInstance.current = showResourceDetailsDialog({
      accountId,
      networkId,
      onClose: () => {
        resourceDialogInstance.current = null;
      },
    });
  }, [accountId, networkId]);

  const resources =
    feeTron && unsignedTxs.length <= 1
      ? intl.formatMessage(
          { id: ETranslations.global_energy_bandwidth_num },
          {
            num_1: feeTron.requiredEnergy ?? '0',
            num_2: feeTron.requiredBandwidth ?? '0',
          },
        )
      : undefined;
  // A transaction that takes no energy (a TRX transfer) says only its bandwidth: the bandwidth half of the same words, so
  // each language keeps its own grammar (a number before the noun, the case it takes after one).
  let bandwidthOnly: string | undefined;
  if (resources && !Number(feeTron?.requiredEnergy ?? 0)) {
    const parts = intl
      .formatMessage(
        { id: ETranslations.global_energy_bandwidth_num },
        {
          num_1: ENERGY_MARK,
          num_2: feeTron?.requiredBandwidth ?? '0',
        },
      )
      .split('+')
      .map((part) => part.trim());
    bandwidthOnly =
      parts.length === 2
        ? parts.find((part) => !part.includes(ENERGY_MARK))
        : undefined;
  }
  return { resources, bandwidthOnly, openDetails };
}

// The new page: a line like the others, right above the network fee, which is what pays for them. "Resources" at the
// left, dashed as the app's other words that explain themselves, what the transaction takes at the right.
export function TxTronResourcesRow(props: ITronResourcesProps) {
  const intl = useIntl();
  const { resources, bandwidthOnly } = useTronResources(props);
  const [{ isResourceRentalNeeded }] = useTronResourceRentalInfoAtom();
  const valueAlign = useSignatureConfirmValueAlign();
  if (!resources) {
    return null;
  }
  // With energy rental on offer, its row stands in for this one: the energy is rented for this transaction rather than
  // taken from the account, and the fee already says what that costs. Gone for the offer, not for the switch, so turning
  // the rental off doesn't bring the line back above the switch and move it under the finger.
  if (isResourceRentalNeeded) {
    return <ResourceRental isRowLayout />;
  }
  return (
    <YStack>
      <SignatureConfirmRow
        label={
          <DashText
            size="$bodyMd"
            color="$textSubdued"
            dashOverlay
            tooltip={intl.formatMessage({
              id: ETranslations.global_energy_bandwidth_desc,
            })}
          >
            {intl.formatMessage({ id: ETranslations.global_resources })}
          </DashText>
        }
      >
        <SignatureConfirmValueText textAlign={valueAlign.text}>
          {bandwidthOnly ?? resources}
        </SignatureConfirmValueText>
      </SignatureConfirmRow>
      <ResourceRental isRowLayout />
    </YStack>
  );
}

function ExtraInfoTron({
  style,
  isRowLayout,
  ...props
}: ITronResourcesProps & {
  style?: IStackProps;
  // The new page draws them above its fee (TxTronResourcesRow).
  isRowLayout?: boolean;
}) {
  const intl = useIntl();
  const { resources, openDetails } = useTronResources(props);

  if (!resources || isRowLayout) {
    return null;
  }

  return (
    <SignatureConfirmItem {...(style as IYStackProps)}>
      <XStack alignItems="center" justifyContent="space-between">
        <XStack
          {...listItemPressStyle}
          alignSelf="flex-start"
          gap="$1.5"
          px="$1"
          mx="$-1"
          alignItems="center"
          userSelect="none"
          borderRadius="$1"
          focusable
          focusVisibleStyle={{
            outlineColor: '$focusRing',
            outlineWidth: 2,
            outlineStyle: 'solid',
            outlineOffset: 0,
          }}
          onPress={openDetails}
        >
          <SignatureConfirmItem.Label>
            {intl.formatMessage({ id: ETranslations.global_resources })}
          </SignatureConfirmItem.Label>
          <Icon name="InfoCircleOutline" size="$4.5" color="$iconSubdued" />
        </XStack>
      </XStack>
      <SignatureConfirmItem.Value>{resources}</SignatureConfirmItem.Value>
      <ResourceRental />
    </SignatureConfirmItem>
  );
}

export default memo(ExtraInfoTron);
