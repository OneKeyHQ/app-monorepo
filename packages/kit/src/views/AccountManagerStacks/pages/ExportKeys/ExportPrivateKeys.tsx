import { useCallback, useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';
import { useDebouncedCallback } from 'use-debounce';

import type {
  IKeyOfIcons,
  IPageScreenProps,
  IPropsWithTestId,
  ITextAreaInputProps,
} from '@onekeyhq/components';
import {
  Form,
  Page,
  SizableText,
  Stack,
  TextAreaInput,
  useClipboard,
  useMedia,
} from '@onekeyhq/components';
import { useForm } from '@onekeyhq/components/src/hooks/useForm';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  AccountSelectorProviderMirror,
  ControlledNetworkSelectorTrigger,
} from '@onekeyhq/kit/src/components/AccountSelector';
import { DeriveTypeSelectorFormField } from '@onekeyhq/kit/src/components/AccountSelector/DeriveTypeSelectorTrigger';
import { useKeylessSunset } from '@onekeyhq/kit/src/components/KeylessWallet/useKeylessSunset';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import useRecoveryPhraseProtected from '@onekeyhq/kit/src/hooks/useRecoveryPhraseProtected';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  blockIfKeylessSunset,
  getKeylessDestinationWalletId,
} from '@onekeyhq/kit/src/utils/botWalletAccountUtils';
import { showBotWalletDisabledToast } from '@onekeyhq/kit/src/utils/botWalletDisabledToast';
import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { getRetiredPresetNetwork } from '@onekeyhq/shared/src/config/presetNetworks';
import {
  EOneKeyErrorClassNames,
  type IOneKeyError,
} from '@onekeyhq/shared/src/errors/types/errorTypes';
import errorUtils from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EAccountManagerStacksRoutes,
  IAccountManagerStacksParamList,
  IExportAccountSecretKeysRouteParams,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { noopObject } from '@onekeyhq/shared/src/utils/miscUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { showCopyPrivateKeysDialog } from './showCopyPrivateKeysDialog';

type IFormValues = {
  networkId?: string;
  deriveType?: IAccountDeriveTypes | '';
  rawKeyContent: string;
};

const SECURE_ENTRY_PLACEHOLDER =
  '••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••';

function SecureEntryTextArea({
  secureEntry,
  value,
  onChange,
  ...props
}: Omit<ITextAreaInputProps, 'onChange'> & {
  onChange?: ITextAreaInputProps['onChangeText'];
  secureEntry: boolean;
}) {
  return (
    <TextAreaInput
      testID="account-key-input"
      value={secureEntry ? SECURE_ENTRY_PLACEHOLDER : value}
      onChangeText={onChange}
      numberOfLines={platformEnv.isNativeAndroid ? 10 : 3}
      {...props}
    />
  );
}

function ExportPrivateKeysPage({
  indexedAccount,
  account,
  accountName,
  title,
  exportType,
}: IExportAccountSecretKeysRouteParams) {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const navigation = useAppNavigation();

  const intl = useIntl();
  const media = useMedia();

  const [secureEntry, setSecureEntry] = useState(true);
  const clipboard = useClipboard();
  const keylessWalletId = getKeylessDestinationWalletId({
    walletId: indexedAccount?.walletId,
    accountId: account?.id,
    indexedAccountId: indexedAccount?.id,
  });
  const blocked = useKeylessSunset().isSunset && !!keylessWalletId;

  const isImportedAccount = useMemo(
    () =>
      Boolean(
        account &&
        !indexedAccount &&
        accountUtils.isImportedAccount({ accountId: account?.id }),
      ),
    [account, indexedAccount],
  );

  const isWatchingAccount = useMemo(
    () =>
      Boolean(
        account &&
        !indexedAccount &&
        accountUtils.isWatchingAccount({ accountId: account?.id }),
      ),
    [account, indexedAccount],
  );

  const isHdAccount = !!indexedAccount;

  const { result: networkIds = [] } = usePromiseResult(async () => {
    if (
      (isImportedAccount && account?.createAtNetwork) ||
      (isWatchingAccount && account?.createAtNetwork)
    ) {
      return [account?.createAtNetwork];
    }
    const networksInfo =
      await backgroundApiProxy.serviceNetwork.getSupportExportAccountKeyNetworks(
        {
          exportType,
          walletId: indexedAccount?.walletId,
        },
      );
    return networksInfo.map((n) => n.network.id);
  }, [
    account?.createAtNetwork,
    exportType,
    isImportedAccount,
    isWatchingAccount,
    indexedAccount?.walletId,
  ]);

  const initialNetworkId = useMemo(() => {
    if (isImportedAccount || isWatchingAccount) {
      return account?.createAtNetwork || getNetworkIdsMap().btc;
    }
    return activeAccount?.network?.id || getNetworkIdsMap().btc;
  }, [
    account?.createAtNetwork,
    activeAccount?.network?.id,
    isImportedAccount,
    isWatchingAccount,
  ]);
  const form = useForm<IFormValues>({
    values: {
      networkId: initialNetworkId,
      deriveType: activeAccount?.deriveType ?? undefined,
      rawKeyContent: '',
    },
    mode: 'onChange',
    reValidateMode: 'onBlur',
  });
  const rawKeyContent = form.watch('rawKeyContent');

  const isKeyContentVisible =
    !secureEntry &&
    Boolean(rawKeyContent) &&
    rawKeyContent !== SECURE_ENTRY_PLACEHOLDER;

  useRecoveryPhraseProtected({
    enabled: isKeyContentVisible,
    dialogType: 'sensitiveInformation',
  });

  const networkIdValue = form.watch('networkId');
  const deriveTypeValue = form.watch('deriveType');

  const reset = useCallback(() => {
    form.setValue('rawKeyContent', '');
    form.clearErrors('rawKeyContent');
    setSecureEntry(true);
  }, [form]);

  const generateKey = useCallback(
    async ({
      accountId,
      indexedAccountId,
      networkId,
      deriveType,
    }: {
      accountId: string | undefined;
      indexedAccountId: string | undefined;
      networkId: string;
      deriveType: IAccountDeriveTypes | undefined | '';
    }) => {
      reset();
      if ((!indexedAccountId && !accountId) || !networkId) {
        return;
      }
      if (isHdAccount && !deriveType) {
        return;
      }
      try {
        const key =
          await backgroundApiProxy.serviceAccount.exportAccountKeysByType({
            indexedAccountId,
            accountId,
            networkId,
            deriveType: deriveType || undefined,
            exportType,
            accountName,
          });
        if (key) {
          form.setValue('rawKeyContent', key);
        } else if (keylessWalletId) {
          showBotWalletDisabledToast('export', 'keylessSunset');
        }
      } catch (error) {
        const ignoreErrorClasses: Array<EOneKeyErrorClassNames | undefined> = [
          EOneKeyErrorClassNames.PasswordPromptDialogCancel,
        ];
        if (!ignoreErrorClasses.includes((error as IOneKeyError)?.className)) {
          form.setError(
            'rawKeyContent',
            // form.setError use {...error} which will lose error.message
            // so we should use errorUtils.toPlainErrorObject to convert error to plain object
            errorUtils.toPlainErrorObject(error as any) ?? { message: 'error' },
          );
        }
        throw error;
      }
    },
    [accountName, exportType, form, isHdAccount, keylessWalletId, reset],
  );
  const generateKeyDebounced = useDebouncedCallback(generateKey, 600);

  const refreshKey = useCallback(
    async ({ noDebouncedCall }: { noDebouncedCall?: boolean } = {}) => {
      const fn = noDebouncedCall ? generateKey : generateKeyDebounced;
      await fn({
        accountId: account?.id,
        indexedAccountId: indexedAccount?.id,
        networkId: networkIdValue || '',
        deriveType: deriveTypeValue,
      });
    },
    [
      account?.id,
      deriveTypeValue,
      generateKey,
      generateKeyDebounced,
      indexedAccount?.id,
      networkIdValue,
    ],
  );

  // A key revealed before sunset may already be cached in the open form.
  const getKeyForAction = useCallback(async () => {
    if (blocked) {
      showBotWalletDisabledToast('export', 'keylessSunset');
      return;
    }
    const cached = form.getValues('rawKeyContent');
    if (!cached || cached === SECURE_ENTRY_PLACEHOLDER) {
      await refreshKey({ noDebouncedCall: true });
    }
    if (!form.getValues('rawKeyContent')) return;
    if (
      keylessWalletId &&
      (await blockIfKeylessSunset({ walletId: keylessWalletId }, 'export'))
    ) {
      reset();
      return;
    }
    return form.getValues('rawKeyContent');
  }, [blocked, form, keylessWalletId, refreshKey, reset]);

  const actions: IPropsWithTestId<{
    iconName?: IKeyOfIcons;
    onPress?: () => void;
    loading?: boolean;
  }>[] = useMemo(
    () => [
      {
        testID: 'account-key-show-btn',
        iconName: secureEntry ? 'EyeOutline' : 'EyeOffOutline',
        onPress: async () => {
          if (!secureEntry) {
            reset();
          } else if (await getKeyForAction()) {
            setSecureEntry(false);
          }
        },
      },
      {
        iconName: 'Copy3Outline',
        testID: 'account-key-copy-btn',
        onPress: async () => {
          const keyContent = await getKeyForAction();
          if (!keyContent) return;
          if (exportType === 'privateKey') {
            showCopyPrivateKeysDialog({
              title: intl.formatMessage({
                id: ETranslations.global_private_key_copy,
              }),
              description: intl.formatMessage({
                id: ETranslations.global_private_key_copy_information,
              }),
              showCheckBox: true,
              defaultChecked: false,
              rawKeyContent: keyContent,
            });
          } else {
            clipboard.copyText(keyContent);
          }
        },
      },
    ],
    [clipboard, exportType, getKeyForAction, intl, reset, secureEntry],
  );

  useEffect(() => {
    if (networkIdValue) {
      // reset deriveType when networkId changed, DeriveTypeSelectorTriggerStaticInput will re-fetch deriveTypes from global settings
      form.setValue('deriveType', '');
    }
  }, [form, networkIdValue]);

  useEffect(() => {
    noopObject(networkIdValue, deriveTypeValue, blocked);
    reset();
  }, [blocked, deriveTypeValue, networkIdValue, reset]);

  // use manual refreshKey instead of auto refreshKey
  // useEffect(() => {
  //   void refreshKey();
  // }, [refreshKey]);

  const keyLabel = useMemo(() => {
    let label = 'key';
    if (exportType === 'publicKey') {
      label = intl.formatMessage({ id: ETranslations.global_public_key });
    }
    if (exportType === 'privateKey') {
      label = intl.formatMessage({ id: ETranslations.global_private_key });
    }
    return label;
  }, [exportType, intl]);

  return (
    <Page scrollEnabled safeAreaEnabled>
      <Page.Header title={title} />
      <Page.Body p="$4">
        <Form form={form}>
          <Form.Field
            label={intl.formatMessage({ id: ETranslations.global_network })}
            name="networkId"
            disabled={isImportedAccount}
            // editable={!isImportedAccount}
          >
            <ControlledNetworkSelectorTrigger
              disabled={isImportedAccount}
              editable={!isImportedAccount}
              networkIds={networkIds}
              fixedNetwork={
                isImportedAccount
                  ? getRetiredPresetNetwork(account?.createAtNetwork)
                  : undefined
              }
            />
          </Form.Field>

          {!isImportedAccount && !isWatchingAccount ? (
            <DeriveTypeSelectorFormField
              fieldName="deriveType"
              networkId={networkIdValue}
            />
          ) : null}

          <Form.Field label={keyLabel} name="rawKeyContent">
            <SecureEntryTextArea
              secureEntry={secureEntry || blocked}
              testID="account-key-input"
              size={media.gtMd ? 'medium' : 'large'}
              editable={false}
              addOns={actions}
            />
          </Form.Field>
        </Form>

        {exportType === 'privateKey' ? (
          <Stack py="$4">
            <Stack h="$4" />
            <SizableText color="$textSubdued" size="$headingSm">
              {intl.formatMessage({
                id: ETranslations.faq_private_key,
              })}
            </SizableText>
            <SizableText color="$textSubdued" size="$bodyMd">
              {intl.formatMessage({
                id: ETranslations.faq_private_key_desc,
              })}
            </SizableText>

            <Stack h="$4" />

            <SizableText color="$textSubdued" size="$headingSm">
              {intl.formatMessage({
                id: ETranslations.faq_private_key_keep,
              })}
            </SizableText>
            <SizableText color="$textSubdued" size="$bodyMd">
              {intl.formatMessage({
                id: ETranslations.faq_private_key_keep_desc,
              })}
            </SizableText>
          </Stack>
        ) : null}

        {process.env.NODE_ENV !== 'production' ? (
          <Stack mt="$8">
            <SizableText>networkId: {networkIdValue}</SizableText>
            <SizableText>deriveType: {deriveTypeValue}</SizableText>
          </Stack>
        ) : null}
      </Page.Body>
      <Page.Footer
        onConfirmText={intl.formatMessage({
          id: ETranslations.global_done,
        })}
        confirmButtonProps={{
          disabled: false,
        }}
        onConfirm={async () => {
          void navigation.popStack();
        }}
      />
    </Page>
  );
}

export default function ExportPrivateKeys({
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  route,
}: IPageScreenProps<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.ExportPrivateKeysPage
>) {
  return (
    <AccountSelectorProviderMirror
      enabledNum={[0]}
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
    >
      <ExportPrivateKeysPage {...route.params} />
    </AccountSelectorProviderMirror>
  );
}
