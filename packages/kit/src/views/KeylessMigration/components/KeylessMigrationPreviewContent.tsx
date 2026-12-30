import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Icon, SizableText, Spinner, YStack } from '@onekeyhq/components';
import type { IKeylessMigrationPlan } from '@onekeyhq/shared/types/keylessMigration';

import { getKeylessMigrationCopy } from '../keylessSunsetCopy';
import { TransferTable } from '../transfer/TransferTable';
import { useTransferView } from '../transfer/useTransferView';

import { ManualTransferNotice } from './ManualTransferNotice';

import type { IPreviewSelection } from '../usePreviewSelection';

export type IKeylessMigrationPreviewContentProps = {
  loading: boolean;
  selection: IPreviewSelection;
  plan?: IKeylessMigrationPlan;
  incompleteScan?: boolean;
};

export function KeylessMigrationPreviewContent({
  loading,
  selection,
  plan,
  incompleteScan,
}: IKeylessMigrationPreviewContentProps) {
  const view = useTransferView(plan?.planId);
  const intl = useIntl();
  const copy = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );

  if (loading) {
    return (
      <YStack flex={1} alignItems="center" justifyContent="center">
        <Spinner size="large" />
      </YStack>
    );
  }

  if (!plan) {
    return (
      <YStack
        flex={1}
        alignItems="center"
        justifyContent="center"
        px="$6"
        gap="$3"
      >
        <SizableText size="$bodyLg">{copy.preview.planExpired}</SizableText>
      </YStack>
    );
  }

  return (
    <YStack flex={1} minHeight={0}>
      {plan.chains.length === 0 ? (
        <YStack
          py="$8"
          alignItems="center"
          gap="$2"
          testID="keyless-migration-preview-empty"
        >
          <Icon
            name={incompleteScan ? 'InfoCircleOutline' : 'CheckRadioSolid'}
            size="$8"
            color={incompleteScan ? '$iconCaution' : '$iconSuccess'}
          />
          <SizableText size="$headingSm" textAlign="center">
            {copy.preview.emptyTitle}
          </SizableText>
          {incompleteScan ? (
            <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
              {copy.step5.noResultsHint}
            </SizableText>
          ) : null}
          <ManualTransferNotice text={copy.manualTransferNotice} />
        </YStack>
      ) : (
        <TransferTable
          view={view}
          key={selection.filterRequest.key}
          stage="preview"
          items={selection.items}
          history={plan.previousItems}
          selected={new Set(selection.selected.map((row) => row.id))}
          initialFilter={selection.filterRequest.blocked ? 'blocked' : 'all'}
          change={selection.change}
        />
      )}
    </YStack>
  );
}
