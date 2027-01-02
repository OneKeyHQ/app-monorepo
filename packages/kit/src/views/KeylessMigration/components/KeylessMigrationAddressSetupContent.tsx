import { useMemo, useRef } from 'react';

import { useIntl } from 'react-intl';

import {
  Dialog,
  Icon,
  Page,
  SizableText,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { AccountAvatar } from '@onekeyhq/kit/src/components/AccountAvatar';
import { WalletAvatar } from '@onekeyhq/kit/src/components/WalletAvatar';
import type {
  IDBIndexedAccount,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IKeylessMigrationWalletMissingAddresses } from '@onekeyhq/shared/types/keylessMigration';

import { getKeylessMigrationCopy } from '../keylessSunsetCopy';

export type IKeylessMigrationAddressSetupContentProps = {
  checking: boolean;
  cards: IKeylessMigrationWalletMissingAddresses[];
  sourceWallet?: IDBWallet;
  targetWallet?: IDBWallet;
  sourceIndexedAccountIds?: string[];
  targetIndexedAccountId?: string;
};

export function KeylessMigrationAddressSetupContent({
  checking,
  cards,
  sourceWallet,
  targetWallet,
  sourceIndexedAccountIds,
  targetIndexedAccountId,
}: IKeylessMigrationAddressSetupContentProps) {
  const intl = useIntl();
  const copy = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );

  if (checking) {
    return (
      <YStack
        flex={1}
        alignItems="center"
        justifyContent="center"
        px="$6"
        py="$10"
        gap="$3"
        testID="keyless-migration-address-setup-checking"
      >
        <Spinner size="large" />
        <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
          {copy.addressSetup.checking}
        </SizableText>
      </YStack>
    );
  }

  if (!cards.length) {
    return (
      <YStack
        alignItems="center"
        px="$6"
        py="$10"
        gap="$3"
        testID="keyless-migration-address-check-failed"
      >
        <Icon name="ErrorOutline" size="$10" color="$iconCritical" />
        <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
          {copy.addressSetup.checkFailed}
        </SizableText>
      </YStack>
    );
  }

  return (
    <YStack
      px="$5"
      py="$4"
      gap="$4"
      testID="keyless-migration-address-setup-list"
    >
      {cards.map((task) => {
        const wallet = task.role === 'source' ? sourceWallet : targetWallet;
        const roleLabel = intl.formatMessage({
          id:
            task.role === 'source'
              ? ETranslations.global_from
              : ETranslations.global_to,
        });
        const resolvedTargetAccountId =
          task.role === 'target'
            ? task.targetAccountId || targetIndexedAccountId
            : undefined;
        let detail: string | undefined;
        if (task.role === 'target') {
          detail = task.accountName ? `/ ${task.accountName}` : undefined;
        } else {
          const sourceCount =
            task.selectedAccountCount ??
            (sourceIndexedAccountIds?.length || task.missingAccountCount);
          const countLabel = intl.formatMessage(
            { id: ETranslations.global_count_accounts },
            { count: sourceCount },
          );
          detail = `(${countLabel})`;
        }
        const hasMissingForCard = task.missingPairCount > 0;

        return (
          <YStack
            key={task.role}
            gap="$2"
            testID={`keyless-migration-address-setup-${task.role}`}
          >
            <SizableText size="$bodyMdMedium" color="$textSubdued">
              {roleLabel}
            </SizableText>
            <XStack
              p="$4"
              borderRadius="$3"
              bg="$bgSubdued"
              borderWidth={1}
              borderColor="$borderSubdued"
              alignItems="center"
              gap="$3"
            >
              {resolvedTargetAccountId ? (
                <AccountAvatar
                  loading={<AccountAvatar.Loading w="$8" h="$8" />}
                  loadingStrategy="static"
                  size="medium"
                  wallet={wallet}
                  indexedAccount={
                    {
                      id: resolvedTargetAccountId,
                      idHash: task.accountIdHash,
                    } as IDBIndexedAccount
                  }
                />
              ) : (
                <WalletAvatar wallet={wallet} size="$8" status={undefined} />
              )}
              <YStack flex={1} minWidth={0} gap="$0.5">
                <XStack
                  alignItems="center"
                  gap="$1"
                  minWidth={0}
                  testID={`keyless-migration-address-setup-${task.role}-title`}
                >
                  <SizableText
                    size="$bodyLgMedium"
                    numberOfLines={1}
                    flexShrink={1}
                    minWidth={0}
                  >
                    {task.walletName}
                  </SizableText>
                  {detail ? (
                    <SizableText
                      size="$bodyLgMedium"
                      numberOfLines={1}
                      flexShrink={0}
                      maxWidth="65%"
                    >
                      {detail}
                    </SizableText>
                  ) : null}
                </XStack>
                <SizableText
                  size="$bodySm"
                  color={hasMissingForCard ? '$textCritical' : '$textSuccess'}
                  testID={`keyless-migration-address-setup-${task.role}-subtitle`}
                >
                  {hasMissingForCard
                    ? copy.addressSetup.missingDetail(
                        task.missingPairCount,
                        task.missingNetworkIds?.length,
                      )
                    : copy.addressSetup.addressCount(
                        task.existingAddressCount,
                        task.existingNetworkCount,
                      )}
                </SizableText>
              </YStack>
            </XStack>
          </YStack>
        );
      })}
    </YStack>
  );
}

export function AddressSetupFooter({
  embedded,
  attempted,
  disabled,
  loading,
  missingSource,
  missingTarget,
  onCreate,
  onNext,
  onRetryCheck,
}: {
  embedded?: boolean;
  attempted: boolean;
  disabled: boolean;
  loading?: boolean;
  missingSource: number;
  missingTarget: number;
  onRetryCheck?: () => void;
  onCreate: () => void | Promise<void>;
  onNext: () => void;
}) {
  const intl = useIntl();
  const copy = getKeylessMigrationCopy(intl.locale).addressSetup;
  const Footer = embedded ? Page.FooterActions : Page.Footer;
  const warningOpen = useRef(false);
  const remaining = missingSource + missingTarget;
  const needsCreation = remaining > 0 && !attempted;
  let actionText = intl.formatMessage({ id: ETranslations.global_next });
  if (onRetryCheck)
    actionText = intl.formatMessage({ id: ETranslations.global_retry });
  else if (needsCreation) actionText = copy.createAction;
  const confirm = () => {
    if (disabled || warningOpen.current) return;
    if (onRetryCheck) {
      onRetryCheck();
      return;
    }
    if (needsCreation) {
      void onCreate();
      return;
    }
    if (remaining === 0) {
      onNext();
      return;
    }
    warningOpen.current = true;
    Dialog.show({
      tone: 'warning',
      onClose: () => {
        warningOpen.current = false;
      },
      title: copy.incompleteConfirmTitle(remaining),
      description: copy.incompleteConfirmDesc(missingSource, missingTarget),
      onConfirmText: copy.retryCreation,
      onCancelText: copy.skipAndScan,
      footerProps: { flexWrap: 'wrap-reverse' },
      confirmButtonProps: { flexBasis: 'auto' },
      cancelButtonProps: { flexBasis: 'auto' },
      onConfirm: async (instance) => {
        await instance.close();
        void onCreate();
      },
      onCancel: async (close) => {
        await close?.();
        onNext();
      },
    });
  };
  return (
    <Footer
      onConfirm={confirm}
      onConfirmText={actionText}
      confirmButtonProps={{
        disabled,
        loading,
        testID: embedded
          ? 'gallery-step5-next'
          : 'keyless-migration-address-setup-confirm-btn',
      }}
    />
  );
}
