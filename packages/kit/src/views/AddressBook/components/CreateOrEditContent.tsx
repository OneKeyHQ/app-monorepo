import { useCallback, useEffect, useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  Form,
  IconButton,
  Input,
  Page,
  SizableText,
  Stack,
  TextAreaInput,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import {
  type IFormMode,
  type IReValidateMode,
  type UseFormReturn,
  useForm,
} from '@onekeyhq/components/src/hooks/useForm';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  AddressInput,
  type IAddressInputValue,
} from '@onekeyhq/kit/src/components/AddressInput';
import { ChainSelectorInput } from '@onekeyhq/kit/src/components/ChainSelectorInput';
import { useValidateMemoField } from '@onekeyhq/kit/src/hooks/useValidateMemoField';
import { getRetiredPresetNetwork } from '@onekeyhq/shared/src/config/presetNetworks';
import { IMPL_ZCASH } from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IOneKeyErrorI18nInfo } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EChangeHistoryContentType,
  EChangeHistoryEntityType,
} from '@onekeyhq/shared/src/types/changeHistory';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import {
  getUnsupportedMemoAddressMessageKey,
  isMemoSupportedForAddress,
} from '@onekeyhq/shared/src/utils/memoAddressPolicyUtils';
import { encodeZcashMemo } from '@onekeyhq/shared/src/utils/zcashMemo';

import { buildChangeHistoryInputAddon } from '../../../components/ChangeHistoryDialog/ChangeHistoryDialog';
import { useAccountData } from '../../../hooks/useAccountData';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { AddressBookTestIDs } from '../testIDs';

import type { IAddressItem } from '../type';

type ICreateOrEditContentProps = {
  title?: string;
  item: IAddressItem;
  isSubmitLoading?: boolean;
  // Lock every field that is part of the entry's routing identity (network,
  // address, memo, note). `name` stays editable. Routing fields are immutable
  // post-create because the cloud sync layer keys items by (networkImpl +
  // address) and chains like XRP/Cosmos/Algorand treat memo/note as part of
  // the destination.
  lockRoutingFields?: boolean;
  onSubmit: (item: IAddressItem) => Promise<void>;
  onRemove?: (item: IAddressItem) => void;
  nameHistoryInfo?: {
    entityId: string;
    entityType: EChangeHistoryEntityType.AddressBook;
    contentType: EChangeHistoryContentType.Name;
  };
};

type IFormValues = Omit<IAddressItem, 'address'> & {
  address: IAddressInputValue;
};

function TimeRow({ title, time }: { title: string; time?: number }) {
  if (!time) {
    return null;
  }
  return (
    <XStack jc="space-between">
      <SizableText color="$textSubdued" size="$bodyMd">
        {title}
      </SizableText>
      <SizableText size="$bodyMd">{formatDate(new Date(time))}</SizableText>
    </XStack>
  );
}

export function CreateOrEditContent({
  title,
  item,
  onSubmit,
  onRemove,
  nameHistoryInfo,
  isSubmitLoading,
  lockRoutingFields,
}: ICreateOrEditContentProps) {
  const intl = useIntl();
  const retiredNetwork = lockRoutingFields
    ? getRetiredPresetNetwork(item.networkId)
    : undefined;

  const headerRight = useCallback(
    () =>
      onRemove ? (
        <IconButton
          icon="DeleteOutline"
          variant="tertiary"
          onPress={() => onRemove(item)}
          testID={AddressBookTestIDs.formRemoveBtn}
        />
      ) : null,
    [onRemove, item],
  );

  const formOption = useMemo(
    () => ({
      defaultValues: {
        id: item.id,
        networkId: item.networkId,
        name: item.name,
        memo: item.memo,
        note: item.note,
        address: { raw: item.address, resolved: '' } as IAddressInputValue,
      },
      mode: 'onChange' as IFormMode,
      reValidateMode: 'onChange' as IReValidateMode,
      onSubmit: async (form: UseFormReturn<IFormValues>) => {
        const values = form.getValues();
        await onSubmit?.({
          id: values.id,
          name: values.name,
          networkId: values.networkId,
          address: retiredNetwork
            ? item.address
            : (values.address.resolved ?? ''),
          memo: values.memo,
          note: values.note,
          isAllowListed: true,
        });
      },
    }),
    [
      item.address,
      item.id,
      item.memo,
      item.name,
      item.networkId,
      item.note,
      onSubmit,
      retiredNetwork,
    ],
  );
  const media = useMedia();
  const form = useForm<IFormValues>(formOption);
  const networkId = form.watch('networkId');
  const pending = form.watch('address.pending');
  const resolvedAddress = form.watch('address.resolved');
  const memoValue = form.watch('memo');

  const { result: addressBookEnabledNetworkIds } = usePromiseResult(
    async () => {
      const resp =
        await backgroundApiProxy.serviceNetwork.getAddressBookEnabledNetworks();
      const networkIds = resp.map((o) => o.id);
      return networkIds;
    },
    [],
    { initResult: [] },
  );

  const { vaultSettings } = useAccountData({
    networkId,
  });

  const isZcashMemo = vaultSettings?.impl === IMPL_ZCASH;
  const hasMemoAddressPolicy = Boolean(vaultSettings?.memoAddressPolicy);
  const memoSupportedForAddress = isMemoSupportedForAddress({
    vaultSettings,
    address: resolvedAddress,
  });
  const shouldShowMemoForm = Boolean(
    vaultSettings?.withMemo &&
    (memoSupportedForAddress || (lockRoutingFields && Boolean(memoValue))),
  );

  useEffect(() => {
    if (lockRoutingFields || !hasMemoAddressPolicy) return;
    if (!pending && !memoSupportedForAddress) {
      if (form.getValues('memo')) {
        form.setValue('memo', '', { shouldValidate: true });
      }
      if (form.formState.errors.memo) {
        form.clearErrors('memo');
      }
      return;
    }
    if (
      memoSupportedForAddress &&
      (form.getValues('memo') || form.formState.errors.memo)
    ) {
      void form.trigger('memo');
    }
  }, [
    form,
    hasMemoAddressPolicy,
    lockRoutingFields,
    memoSupportedForAddress,
    pending,
  ]);

  const renderNoteForm = useCallback(() => {
    if (!vaultSettings?.withNote) return null;
    const maxLength = vaultSettings?.noteMaxLength ?? 512;
    return (
      <Form.Field
        label={intl.formatMessage({
          id: ETranslations.global_Note,
        })}
        optional
        name="note"
        rules={{
          maxLength: {
            value: maxLength,
            message: intl.formatMessage(
              {
                id: ETranslations.send_memo_up_to_length,
              },
              {
                number: maxLength,
              },
            ),
          },
        }}
      >
        <TextAreaInput
          numberOfLines={2}
          size={media.gtMd ? 'medium' : 'large'}
          placeholder={intl.formatMessage({
            id: ETranslations.global_Note,
          })}
          testID={AddressBookTestIDs.formNoteInput}
          editable={!lockRoutingFields}
        />
      </Form.Field>
    );
  }, [
    intl,
    lockRoutingFields,
    media.gtMd,
    vaultSettings?.noteMaxLength,
    vaultSettings?.withNote,
  ]);

  const validateMemoField = useValidateMemoField({
    networkId,
    numericOnlyMemo: vaultSettings?.numericOnlyMemo,
    supportMemoValidation: vaultSettings?.supportMemoValidation,
  });

  const validateAddressBookMemo = useCallback(
    (value: string) => {
      if (lockRoutingFields) return undefined;
      const unsupportedMemoKey = getUnsupportedMemoAddressMessageKey({
        vaultSettings,
        address: resolvedAddress,
        memo: value,
      });
      if (unsupportedMemoKey) {
        return intl.formatMessage({ id: unsupportedMemoKey });
      }
      if (!isZcashMemo) return validateMemoField(value);
      if (!value) return undefined;
      try {
        encodeZcashMemo(value, 'utf8');
        return undefined;
      } catch (error) {
        if (error instanceof OneKeyLocalError && error.key) {
          return intl.formatMessage(
            { id: error.key },
            (error as OneKeyLocalError<IOneKeyErrorI18nInfo>).info,
          );
        }
        return error instanceof Error
          ? error.message
          : intl.formatMessage({ id: ETranslations.global_hex_data_error });
      }
    },
    [
      intl,
      isZcashMemo,
      lockRoutingFields,
      resolvedAddress,
      validateMemoField,
      vaultSettings,
    ],
  );

  const renderMemoForm = useCallback(() => {
    if (!shouldShowMemoForm) return null;

    const maxLength = vaultSettings?.memoMaxLength || 256;
    const isNumericMemo = Boolean(vaultSettings?.numericOnlyMemo);

    return (
      <Form.Field
        label={intl.formatMessage({ id: ETranslations.send_tag })}
        optional
        name="memo"
        rules={{
          maxLength: isZcashMemo
            ? undefined
            : {
                value: maxLength,
                message: intl.formatMessage(
                  {
                    id: ETranslations.dapp_connect_msg_description_can_be_up_to_int_characters,
                  },
                  {
                    number: maxLength,
                  },
                ),
              },
          validate: validateAddressBookMemo,
        }}
      >
        <TextAreaInput
          numberOfLines={2}
          size={media.gtMd ? 'medium' : 'large'}
          placeholder={intl.formatMessage({
            id: ETranslations.send_tag_placeholder,
          })}
          testID={AddressBookTestIDs.formMemoInput}
          keyboardType={
            isNumericMemo && platformEnv.isNative ? 'number-pad' : undefined
          }
          editable={!lockRoutingFields}
        />
      </Form.Field>
    );
  }, [
    intl,
    isZcashMemo,
    lockRoutingFields,
    media.gtMd,
    shouldShowMemoForm,
    validateAddressBookMemo,
    vaultSettings?.memoMaxLength,
    vaultSettings?.numericOnlyMemo,
  ]);

  return (
    <Page scrollEnabled>
      <Page.Header title={title} headerRight={headerRight} />
      <Page.Body p="$4">
        <Form form={form}>
          <Form.Field
            label={intl.formatMessage({
              id: ETranslations.address_book_add_address_chain,
            })}
            name="networkId"
            rules={{ required: true }}
            description={
              networkId.startsWith('evm--') ? (
                <SizableText size="$bodyMd" pt="$1.5" color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.address_book_add_address_add_to_evm_chains,
                  })}
                </SizableText>
              ) : null
            }
          >
            <ChainSelectorInput
              networkIds={addressBookEnabledNetworkIds}
              editable={!lockRoutingFields}
              fixedNetwork={retiredNetwork}
            />
          </Form.Field>
          <Form.Field
            label={intl.formatMessage({
              id: ETranslations.address_book_add_address_name,
            })}
            name="name"
            rules={{
              required: {
                value: true,
                message: intl.formatMessage({
                  id: ETranslations.address_book_add_address_name_empty_error,
                }),
              },
              maxLength: {
                value: 24,
                message: intl.formatMessage(
                  {
                    id: ETranslations.address_book_add_address_name_length_error,
                  },
                  { 'num': 24 },
                ),
              },
              validate: async (text: string) => {
                if (!text?.trim()) {
                  return intl.formatMessage({
                    id: ETranslations.address_book_add_address_name_empty_error,
                  });
                }
                const searched =
                  await backgroundApiProxy.serviceAddressBook.findItem({
                    name: text,
                  });
                if (!searched || item.id === searched.id) {
                  return undefined;
                }
                return intl.formatMessage({
                  id: ETranslations.address_book_add_address_name_exists,
                });
              },
            }}
            testID={AddressBookTestIDs.formNameField}
          >
            <Input
              placeholder={intl.formatMessage({
                id: ETranslations.address_book_add_address_name_required,
              })}
              testID={AddressBookTestIDs.formNameInput}
              flex={1}
              addOns={
                nameHistoryInfo?.entityId
                  ? [
                      buildChangeHistoryInputAddon({
                        changeHistoryInfo: nameHistoryInfo,
                        onChange: (t) => {
                          form.setValue('name', t);
                        },
                      }),
                    ]
                  : undefined
              }
            />
          </Form.Field>

          <Form.Field
            label={intl.formatMessage({
              id: ETranslations.address_book_add_address_address,
            })}
            name={retiredNetwork ? 'address.raw' : 'address'}
            rules={{
              validate: async (output: IAddressInputValue) => {
                if (retiredNetwork) {
                  return;
                }
                if (output.pending) {
                  return;
                }
                if (!output.resolved) {
                  return (
                    output.validateError?.message ??
                    intl.formatMessage({
                      id: ETranslations.address_book_add_address_address_invalid_error,
                    })
                  );
                }
                const searched =
                  await backgroundApiProxy.serviceAddressBook.findItem({
                    address: output.resolved,
                  });
                if (!searched || item.id === searched.id) {
                  return undefined;
                }
                return intl.formatMessage({
                  id: ETranslations.address_book_add_address_address_exists,
                });
              },
            }}
            testID={AddressBookTestIDs.formAddressField}
          >
            {retiredNetwork ? (
              <Input
                editable={false}
                testID={AddressBookTestIDs.formAddressInput}
              />
            ) : (
              <AddressInput
                networkId={networkId}
                placeholder={intl.formatMessage({
                  id: ETranslations.address_book_add_address_address,
                })}
                editable={!lockRoutingFields}
                autoError={false}
                testID={AddressBookTestIDs.formAddressInput}
                enableNameResolve
                enableAddressContract
              />
            )}
          </Form.Field>
          {renderMemoForm()}
          {renderNoteForm()}
        </Form>
        <YStack gap="$2.5" pt="$5">
          <TimeRow
            title={intl.formatMessage({
              id: ETranslations.address_book_edit_added_on,
            })}
            time={item.createdAt}
          />
          <TimeRow
            title={intl.formatMessage({
              id: ETranslations.address_book_edit_last_edited,
            })}
            time={item.updatedAt}
          />
        </YStack>
      </Page.Body>
      <Page.Footer>
        <Stack
          bg="$bgApp"
          flexDirection="column"
          $gtMd={{ flexDirection: 'row', alignItems: 'center' }}
        >
          <Page.FooterActions
            flex={platformEnv.isNative ? undefined : 1}
            onConfirmText={
              isSubmitLoading || form.formState.isSubmitting
                ? intl.formatMessage({
                    id: ETranslations.update_verifying,
                  })
                : intl.formatMessage({
                    id: ETranslations.address_book_add_address_button_save,
                  })
            }
            confirmButtonProps={{
              variant: 'primary',
              loading: isSubmitLoading || form.formState.isSubmitting,
              disabled: !form.formState.isValid || pending,
              onPress: form.submit,
              testID: AddressBookTestIDs.formSaveBtn,
            }}
          />
        </Stack>
      </Page.Footer>
    </Page>
  );
}
