import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { isNil } from 'lodash';
import { useIntl } from 'react-intl';
import { useDebouncedCallback } from 'use-debounce';

import type {
  ICheckedState,
  IPageScreenProps,
  ISelectRenderTriggerProps,
  ISizableTextProps,
} from '@onekeyhq/components';
import {
  Button,
  ButtonGroup,
  Checkbox,
  Divider,
  Icon,
  IconButton,
  NumberSizeableText,
  Page,
  Popover,
  Select,
  SizableText,
  Skeleton,
  Stack,
  Table,
  Toast,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  AccountSelectorProviderMirror,
  ControlledNetworkSelectorTrigger,
} from '@onekeyhq/kit/src/components/AccountSelector';
import { DeriveTypeSelectorFormInput } from '@onekeyhq/kit/src/components/AccountSelector/DeriveTypeSelectorTrigger';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useAccountSelectorEditModeAtom } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import type { IDBUtxoAccount } from '@onekeyhq/kit-bg/src/dbs/local/types';
import type {
  IBatchBuildAccountsAdvancedFlowParams,
  IBatchBuildAccountsNormalFlowParams,
} from '@onekeyhq/kit-bg/src/services/ServiceBatchCreateAccount/ServiceBatchCreateAccount';
import type {
  IAccountDeriveInfoItems,
  IAccountDeriveTypes,
} from '@onekeyhq/kit-bg/src/vaults/types';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type {
  IOneKeyError,
  IOneKeyErrorI18nInfo,
} from '@onekeyhq/shared/src/errors/types/errorTypes';
import {
  ETranslations,
  isKnownTranslationKey,
} from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EAccountManagerStacksRoutes,
  IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { checkIsDefined } from '@onekeyhq/shared/src/utils/assertUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type {
  IBatchCreateAccount,
  INetworkAccount,
} from '@onekeyhq/shared/types/account';
import type { IFetchAccountDetailsResp } from '@onekeyhq/shared/types/address';

import { BATCH_CREATE_ACCONT_ALL_NETWORK_MAX_COUNT } from './BatchCreateAccountFormBase';
import { showBatchCreateAccountPreviewAdvancedDialog } from './PreviewAdvancedDialog';
import { showBatchCreateAccountPreviewPageNumberDialog } from './PreviewPageNumberDialog';
import { showBatchCreateAccountProcessingDialog } from './ProcessingDialog';

import type { IBatchCreateAccountFormValues } from './BatchCreateAccountFormBase';
import type { IntlShape } from 'react-intl';

function DeriveTypeTrigger({ onPress }: ISelectRenderTriggerProps) {
  return (
    <XStack
      role="button"
      userSelect="none"
      alignItems="center"
      px="$2"
      py="$2"
      borderRadius="$full"
      hoverStyle={{
        bg: '$bgHover',
      }}
      pressStyle={{
        bg: '$bgActive',
      }}
      onPress={onPress}
    >
      <Icon name="BranchesOutline" color="$iconSubdued" size="$6" />
    </XStack>
  );
}

// Index column sizing: the "No." column only receives a 20% flex share of the
// row, so a 10-digit account index (e.g. 2147483641) wraps onto two lines.
// Give the column a digit-aware floor instead. The checkbox label renders at
// Brand sans $bodyLgMedium (16px), whose tabular figures advance ~10.1px; round
// up to stay safe on fallback fonts.
const INDEX_DIGIT_WIDTH = 11;
// Checkbox box (~20px) plus the 8px label gap in `Checkbox`.
const INDEX_CHECKBOX_WIDTH = 28;
// Native rows use a 32px column gap. Once the index floor reaches 8 digits it
// no longer fits a 375pt phone together with that gap, so wide-index pages
// fall back to the 16px web gap to keep the address and balance columns
// readable.
const INDEX_COMPACT_GAP_DIGITS = 8;
// A shortened address is about 130pt wide at $bodyMd, and a long index leaves
// its column less than that (103pt next to a 10-digit index on a 375pt
// phone). Native shrinks the text to keep it on one line with both ends
// readable; web cannot shrink a font to fit and keeps wrapping.
const ADDRESS_FIT_PROPS:
  | Pick<
      ISizableTextProps,
      'numberOfLines' | 'adjustsFontSizeToFit' | 'minimumFontScale'
    >
  | undefined = platformEnv.isNative
  ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.7 }
  : undefined;

const MemoDeriveTypeTrigger = memo(DeriveTypeTrigger);

type IBatchCreatePreviewError = {
  key?: ETranslations;
  info?: IOneKeyErrorI18nInfo;
  message: string;
};

function extractBatchCreatePreviewError(
  error: unknown,
): IBatchCreatePreviewError {
  const err =
    error && typeof error === 'object'
      ? (error as IOneKeyError<IOneKeyErrorI18nInfo>)
      : undefined;
  const key =
    typeof err?.key === 'string' && isKnownTranslationKey(err.key)
      ? err.key
      : undefined;
  const info = err?.info && typeof err.info === 'object' ? err.info : undefined;
  let rawMessage = '';
  if (typeof err?.message === 'string') {
    rawMessage = err.message;
  } else if (error instanceof Error) {
    rawMessage = error.message;
  }
  return {
    key,
    info,
    message: rawMessage || 'Error',
  };
}

function formatBatchCreatePreviewError(
  previewError: IBatchCreatePreviewError | undefined,
  intl: IntlShape,
): string {
  if (!previewError) {
    return '';
  }
  if (previewError.key) {
    const hasLoadedMessage =
      !intl.messages ||
      Object.prototype.hasOwnProperty.call(intl.messages, previewError.key);
    if (hasLoadedMessage) {
      try {
        return intl.formatMessage(
          {
            id: previewError.key,
            defaultMessage: previewError.message,
          },
          previewError.info,
        );
      } catch {
        return previewError.message;
      }
    }
  }
  return previewError.message;
}

function BatchCreateAccountPreviewPage({
  walletId,
  defaultNetworkId,
  defaultFrom,
  defaultCount,
  defaultIsAdvancedMode,
}: {
  walletId: string;
  defaultNetworkId: string;
  defaultFrom: string; // start from 1
  defaultCount: string;
  defaultIsAdvancedMode?: boolean;
}) {
  const [previewError, setPreviewError] = useState<
    IBatchCreatePreviewError | undefined
  >(undefined);
  const [, setEditMode] = useAccountSelectorEditModeAtom();
  const { result: networkIdsCompatibleAccount } = usePromiseResult(
    async () => {
      const { networkIdsCompatible } =
        await backgroundApiProxy.serviceNetwork.getNetworkIdsCompatibleWithWalletId(
          { walletId },
        );
      return networkIdsCompatible;
    },
    [walletId],
    { initResult: undefined },
  );

  const [networkId, setNetworkId] = useState(defaultNetworkId);
  const [isAdvancedMode, setIsAdvancedMode] = useState(
    defaultIsAdvancedMode ?? false,
  );
  const [from, setFrom] = useState(defaultFrom ?? '1');
  const [count, setCount] = useState(
    defaultCount ?? String(BATCH_CREATE_ACCONT_ALL_NETWORK_MAX_COUNT),
  );
  const fromInt = useMemo(() => {
    if (isAdvancedMode) {
      return parseInt(from, 10);
    }
    return 1;
  }, [from, isAdvancedMode]);
  const countInt = useMemo(() => {
    if (isAdvancedMode) {
      return parseInt(count, 10);
    }
    return 2 ** 31;
  }, [count, isAdvancedMode]);
  const [advanceExcludedIndexes, setAdvancedExcludedIndexes] = useState<{
    [pathIndex: number]: true;
  }>({});
  const [normalSelectedIndexes, setNormalSelectedIndexes] = useState<{
    [pathIndex: number]: boolean;
  }>({});
  const [deselectedExistingIndexes, setDeselectedExistingIndexes] = useState<{
    [pathIndex: number]: true;
  }>({});
  const deselectedExistingAccountsRef = useRef<{
    [pathIndex: number]: IBatchCreateAccount;
  }>({});
  const deselectedExistingIndexesRef = useRef<{
    [pathIndex: number]: true;
  }>({});
  const selectedIndexesCount = useMemo(
    () => Object.values(normalSelectedIndexes).filter(Boolean).length,
    [normalSelectedIndexes],
  );
  const deselectedExistingCount = useMemo(
    () => Object.values(deselectedExistingIndexes).filter(Boolean).length,
    [deselectedExistingIndexes],
  );
  // Keep ref in sync with state to avoid stale closures
  deselectedExistingIndexesRef.current = deselectedExistingIndexes;

  const pageSize = 10;
  const minPage = 1;
  const [page, setPage] = useState(minPage);
  const maxPage = useMemo(() => Math.ceil(countInt / pageSize), [countInt]);
  const [deriveType, setDeriveType] = useState<
    IAccountDeriveTypes | undefined
  >();
  const [deriveTypeItems, setDeriveTypeItems] =
    useState<IAccountDeriveInfoItems[]>();

  const showPopoverDeriveTypeInfo = useMemo(
    () =>
      !networkUtils.getDefaultDeriveTypeVisibleNetworks().includes(networkId),
    [networkId],
  );
  const currentDeriveTypeInfo = useMemo(() => {
    if (deriveTypeItems) {
      return deriveTypeItems.find((item) => item.value === deriveType);
    }
    return undefined;
  }, [deriveType, deriveTypeItems]);

  const intl = useIntl();
  const media = useMedia();
  const navigation = useAppNavigation();

  const setPageNumber = useCallback(
    (pageNumber: number) => {
      // eslint-disable-next-line no-param-reassign
      pageNumber = parseInt(String(pageNumber), 10);
      if (!Number.isInteger(pageNumber)) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.global_bulk_accounts_page_number_error,
          }),
        });
        return;
      }
      if (pageNumber < minPage) {
        return setPage(minPage);
      }
      if (pageNumber > maxPage) {
        return setPage(maxPage);
      }
      return setPage(pageNumber);
    },
    [intl, maxPage],
  );

  const enableAdvancedMode = useCallback(
    (values: IBatchCreateAccountFormValues) => {
      setPage(minPage);
      setAdvancedExcludedIndexes({});
      setNormalSelectedIndexes({});
      setDeselectedExistingIndexes({});
      deselectedExistingIndexesRef.current = {};
      deselectedExistingAccountsRef.current = {};
      setFrom(values.from);
      setCount(values.count);
      setDeriveType(values.deriveType);
      setIsAdvancedMode(true);
    },
    [],
  );

  const beginIndex = fromInt - 1;
  const endIndex = beginIndex + countInt - 1;

  // Widest index label on the current page; derived from page arithmetic (not
  // the loaded rows) so the header and skeleton rows already use the final
  // width and nothing shifts once data arrives.
  const indexColumnDigits = useMemo(() => {
    const lastLabelOnPage = Math.min(
      fromInt + page * pageSize - 1,
      endIndex + 1,
    );
    return String(Math.max(lastLabelOnPage, 1)).length;
  }, [endIndex, fromInt, page]);
  const indexColumnMinWidth =
    INDEX_CHECKBOX_WIDTH + indexColumnDigits * INDEX_DIGIT_WIDTH;
  const rowGap =
    platformEnv.isNative && indexColumnDigits < INDEX_COMPACT_GAP_DIGITS
      ? '$8'
      : '$4';

  const previewTimes = useRef(0);

  const { result: network } = usePromiseResult(
    () =>
      backgroundApiProxy.serviceNetwork.getNetwork({
        networkId,
      }),
    [networkId],
  );
  const [balanceMap, setBalanceMap] = useState<{
    [key: string]: string | undefined;
  }>({});
  const balanceMapRef = useRef(balanceMap);
  balanceMapRef.current = balanceMap;

  const runCancelAtFirst = useRef(false);

  const {
    result: accounts = [],
    isLoading,
    setResult,
    run,
  } = usePromiseResult(
    async () => {
      try {
        setPreviewError(undefined);
        defaultLogger.account.accountCreatePerf.createAddressRunStart();
        if (!deriveType) {
          return [];
        }
        previewTimes.current += 1;
        const fromIndexInPage = fromInt - 1 + (page - 1) * pageSize;

        const toIndexInPage = Math.min(
          endIndex,
          fromIndexInPage + pageSize - 1,
        );

        const indexes =
          await backgroundApiProxy.serviceBatchCreateAccount.buildIndexesByFromAndTo(
            {
              fromIndex: fromIndexInPage,
              toIndex: toIndexInPage,
            },
          );

        if (
          accountUtils.isHwWallet({ walletId }) &&
          !runCancelAtFirst.current
        ) {
          runCancelAtFirst.current = true;
          // not working for ERROR:
          //    Bridge device disconnected during action
          //    Request failed with status code 400

          // await backgroundApiProxy.serviceHardware.cancel({
          //   walletId,
          // });
        }

        const { accountsForCreate } =
          await backgroundApiProxy.serviceBatchCreateAccount.previewBatchBuildAccounts(
            {
              walletId,
              networkId,
              deriveType,
              indexes,
              saveToCache: true,
            },
          );
        return accountsForCreate;
      } catch (error) {
        // may be second time error
        if (previewTimes.current === 1) {
          // If an error occurs and exits, the user cannot switch to other networks for addition, such as an error under DNX, and cannot switch to ETH
          // navigation.pop();
        }
        setPreviewError(extractBatchCreatePreviewError(error));
        throw error;
      } finally {
        defaultLogger.account.accountCreatePerf.createAddressRunFinished();
      }
    },
    [deriveType, endIndex, fromInt, networkId, page, walletId],
    {
      watchLoading: true,
      debounced: 300,
    },
  );

  useEffect(() => {
    if (networkId) {
      // Both normalSelectedIndexes and deselectedExistingIndexes are kept
      // global across network/deriveType changes (OK-51089). The user's
      // intent — add at index 6, remove at index 3 — is wallet-level: add
      // creates indexedAccounts, remove drops indexedAccounts which
      // cascades to all networks under the wallet. So when the user
      // switches networks the same checked pattern is what they expect to
      // see, not a fresh canvas.
      setDeriveType(undefined);
      setResult([]);
      // DeriveTypeSelectorFormInput shouldResetDeriveTypeWhenNetworkChanged will handle this internally
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [networkId, setResult]);

  const buildBalanceMapKey = useCallback(
    ({ account }: { account: IBatchCreateAccount }) =>
      `${networkId}--${account.displayAddress || account.address}--${
        (account as IDBUtxoAccount).xpub
      }`,
    [networkId],
  );

  const refreshBalance = useDebouncedCallback(async () => {
    const toFetchBalanceAccounts: IBatchCreateAccount[] = [];
    for (const account of accounts) {
      const key: string = buildBalanceMapKey({ account });
      if (isNil(balanceMapRef.current[key])) {
        toFetchBalanceAccounts.push(account);
      }
    }
    if (toFetchBalanceAccounts.length) {
      const balancesToUpdate: {
        [key: string]: string | undefined;
      } = {};

      await Promise.all(
        toFetchBalanceAccounts.map(async (account) => {
          try {
            const balances: IFetchAccountDetailsResp =
              await backgroundApiProxy.serviceAccountProfile.fetchAccountNativeBalance(
                {
                  account,
                  networkId,
                },
              );
            // Process the balances here
            balancesToUpdate[buildBalanceMapKey({ account })] =
              balances.balanceParsed;
          } catch (_error) {
            //
          }
        }),
      );

      if (Object.keys(balancesToUpdate).length) {
        setBalanceMap((v) => {
          const newValue = { ...v, ...balancesToUpdate };
          return newValue;
        });
      }
    }
  }, 600);

  useEffect(() => {
    if (accounts && !!buildBalanceMapKey && networkId) {
      void refreshBalance();
    }
  }, [accounts, buildBalanceMapKey, networkId, refreshBalance]);

  const selectCheckBox = useCallback(
    ({
      val,
      accountsToSelect,
    }: {
      val: ICheckedState;
      accountsToSelect: IBatchCreateAccount[];
    }) => {
      // Handle existing accounts deselection (for removal)
      setDeselectedExistingIndexes((v) => {
        const keysToRemove = new Set<number>();
        const keysToAdd: Array<{
          pathIndex: number;
          account: IBatchCreateAccount;
        }> = [];
        for (const a of accountsToSelect) {
          if (a.existsInDb) {
            const pathIndex = a.pathIndex ?? -1;
            if (val) {
              keysToRemove.add(pathIndex);
            } else {
              keysToAdd.push({ pathIndex, account: a });
            }
          }
        }
        const newValue = Object.fromEntries(
          Object.entries(v).filter(([k]) => !keysToRemove.has(Number(k))),
        ) as typeof v;
        const newRef = Object.fromEntries(
          Object.entries(deselectedExistingAccountsRef.current).filter(
            ([k]) => !keysToRemove.has(Number(k)),
          ),
        ) as typeof deselectedExistingAccountsRef.current;
        for (const { pathIndex, account } of keysToAdd) {
          newValue[pathIndex] = true;
          newRef[pathIndex] = account;
        }
        deselectedExistingAccountsRef.current = newRef;
        return newValue;
      });

      // Handle new accounts selection (for creation)
      if (isAdvancedMode) {
        if (val === true) {
          setAdvancedExcludedIndexes((v) => {
            const keysToRemove = new Set(
              accountsToSelect
                .filter((a) => !a.existsInDb)
                .map((a) => a.pathIndex ?? -1),
            );
            return Object.fromEntries(
              Object.entries(v).filter(([k]) => !keysToRemove.has(Number(k))),
            ) as typeof v;
          });
        }
        if (val === false) {
          setAdvancedExcludedIndexes((v) => {
            const newValue = { ...v };
            for (const a of accountsToSelect) {
              if (!a.existsInDb) {
                newValue[a.pathIndex ?? -1] = true;
              }
            }
            return newValue;
          });
        }
      } else {
        setNormalSelectedIndexes((v) => {
          const newValue = { ...v };
          for (const a of accountsToSelect) {
            if (!a.existsInDb) {
              newValue[a.pathIndex ?? -1] = !!val;
            }
          }
          return newValue;
        });
      }
    },
    [isAdvancedMode],
  );
  const headerRight = useCallback(
    () => (
      <Stack flexDirection="row" alignItems="center">
        {showPopoverDeriveTypeInfo &&
        currentDeriveTypeInfo &&
        deriveTypeItems &&
        deriveTypeItems?.length > 1 ? (
          <Popover
            title={intl.formatMessage({ id: ETranslations.derivation_path })}
            renderContent={
              <Stack
                px="$4"
                py="$5"
                pt={0}
                $gtMd={{
                  pt: '$5',
                }}
              >
                <SizableText size="$bodyLg" mb="$5">
                  {intl.formatMessage({
                    id: ETranslations.global_generate_amount_select_path,
                  })}
                </SizableText>
                <Divider />
                <Stack mt="$5">
                  <Select.Item
                    label={currentDeriveTypeInfo.label}
                    description={currentDeriveTypeInfo.description}
                  />
                </Stack>
              </Stack>
            }
            renderTrigger={<MemoDeriveTypeTrigger />}
          />
        ) : null}

        <DeriveTypeSelectorFormInput
          visibleOnNetworks={networkUtils.getDefaultDeriveTypeVisibleNetworks()}
          hideIfItemsLTEOne
          value={deriveType}
          onItemsChange={setDeriveTypeItems}
          onChange={(v) => {
            if (deriveType !== v) {
              setDeriveType(v);
            }
          }}
          networkId={networkId || ''}
          defaultTriggerInputProps={{
            size: media.gtMd ? 'medium' : 'large',
          }}
          renderTrigger={DeriveTypeTrigger}
        />

        <ControlledNetworkSelectorTrigger
          value={networkId}
          networkIds={networkIdsCompatibleAccount}
          onChange={setNetworkId}
          excludeAllNetworkItem
          miniMode
          borderWidth={0}
          hitSlop={{
            left: 8,
            top: 8,
            right: 8,
            bottom: 8,
          }}
          mr="$-2"
          px="$2"
          py="$2"
          borderRadius="$full"
          // px="$4"
          // py="$3"
          // borderRadius="$2"
          hoverStyle={{
            bg: '$bgHover',
          }}
          pressStyle={{
            bg: '$bgActive',
          }}
          $gtMd={{
            borderRadius: '$full',
            py: '$2',
          }}
        />
      </Stack>
    ),
    [
      currentDeriveTypeInfo,
      deriveType,
      deriveTypeItems,
      intl,
      media.gtMd,
      networkId,
      showPopoverDeriveTypeInfo,
      networkIdsCompatibleAccount,
    ],
  );

  const totalCount = useMemo<number>(() => {
    if (!isAdvancedMode) {
      return selectedIndexesCount + deselectedExistingCount;
    }
    return (
      countInt -
      Object.values(advanceExcludedIndexes).filter(Boolean).length -
      deselectedExistingCount
    );
  }, [
    advanceExcludedIndexes,
    countInt,
    deselectedExistingCount,
    isAdvancedMode,
    selectedIndexesCount,
  ]);

  const totalCountEstimate = useMemo(() => {
    if (totalCount > 0) {
      return ` (${totalCount})`;
    }
    return '';
  }, [totalCount]);

  const buildRelPathSuffix = useCallback(
    (account: INetworkAccount) => {
      if (networkId === getNetworkIdsMap().dnx) {
        return '';
      }
      if (account.relPath) {
        return `/${account.relPath.replace(/^\/+/, '')}`;
      }
      return '';
    },
    [networkId],
  );

  const getAccountCheckedState = useCallback(
    (account: IBatchCreateAccount) => {
      const pathIndex = account.pathIndex ?? -1;
      if (account.existsInDb) {
        return deselectedExistingIndexes[pathIndex] !== true;
      }
      let checkedState: ICheckedState = false;
      if (isAdvancedMode) {
        checkedState = true;
        if (advanceExcludedIndexes?.[pathIndex] === true) {
          checkedState = false;
        }
      } else {
        checkedState = normalSelectedIndexes[pathIndex] ?? false;
      }
      return checkedState;
    },
    [
      advanceExcludedIndexes,
      deselectedExistingIndexes,
      isAdvancedMode,
      normalSelectedIndexes,
    ],
  );

  const columns = useMemo(
    () => [
      {
        title: intl.formatMessage({
          id: ETranslations.global_generate_amount_number,
        }),
        titleProps: {
          size: '$bodyMd',
          color: '$textDisabled',
        },
        // Yoga sizes a growing column as its min-clamped basis plus its share
        // of what is left, so a floor under the 20% share (the web layout)
        // comes on top of the share on native: the column ends up wider than
        // either one and the address next to it wraps. Native gives it
        // exactly the width it needs instead.
        columnProps: platformEnv.isNative
          ? { flexGrow: 0, flexBasis: indexColumnMinWidth }
          : { flexGrow: 2, flexBasis: 0, minWidth: indexColumnMinWidth },
        dataIndex: 'checkBox',
        columnWidth: 22,
        render: (_: any, account: IBatchCreateAccount) => {
          const checkedState: ICheckedState = getAccountCheckedState(account);
          return (
            <Checkbox
              testID={`batch-create-account-checkbox-${
                account.pathIndex || ''
              }`}
              containerProps={{
                flex: 1,
                pointerEvents: 'none',
              }}
              value={checkedState}
              label={String((account.pathIndex ?? 0) + 1)}
              labelProps={{
                numberOfLines: 10,
              }}
            />
          );
        },
        renderSkeleton: () => (
          <Skeleton width={22} height={22} borderRadius="$full" />
        ),
      },
      {
        title: intl.formatMessage({
          id: ETranslations.global_generate_amount_address,
        }),
        titleProps: {
          size: '$bodyMd',
          color: '$textDisabled',
        },
        align: 'left',
        dataIndex: 'address',
        columnProps: {
          flexGrow: 5,
          flexBasis: 0,
        },
        render: (_: any, account: IBatchCreateAccount) => (
          <YStack py="$1">
            <SizableText size="$bodyMd" {...ADDRESS_FIT_PROPS}>
              {accountUtils.shortenAddress({
                address: networkUtils.isBTCNetwork(networkId)
                  ? account.addressDetail.masterAddress ||
                    account.displayAddress ||
                    account.address
                  : account.displayAddress || account.address,
              })}
            </SizableText>
            <SizableText size="$bodyMd" color="$textSubdued">
              {account.path}
              {buildRelPathSuffix(account)}
            </SizableText>
          </YStack>
        ),
        renderSkeleton: () => (
          <YStack width="100%">
            <Skeleton.BodyMd width="30%" />
            <Skeleton.BodyMd width="50%" />
          </YStack>
        ),
      },
      {
        title: `${intl.formatMessage({
          id: ETranslations.global_generate_amount_balance,
        })}${network?.symbol ? ` (${network.symbol})` : ''}`,
        titleProps: {
          size: '$bodyMd',
          color: '$textDisabled',
        },
        align: 'right',
        dataIndex: 'balance',
        columnProps: {
          flexGrow: 3,
          flexBasis: 0,
        },
        render: (_: any, account: IBatchCreateAccount) => (
          <NumberSizeableText
            size="$bodyMd"
            formatter="balance"
            style={{
              textAlign: 'right',
              wordBreak: 'break-all',
            }}
            formatterOptions={{ tokenSymbol: undefined }}
          >
            {balanceMap[buildBalanceMapKey({ account })] ?? '-'}
          </NumberSizeableText>
        ),
        renderSkeleton: () => (
          <YStack width="100%">
            <Skeleton.BodyMd width="100%" />
          </YStack>
        ),
      },
    ],
    [
      balanceMap,
      buildBalanceMapKey,
      buildRelPathSuffix,
      getAccountCheckedState,
      indexColumnMinWidth,
      intl,
      network?.symbol,
      networkId,
    ],
  );

  const onRow = useCallback(
    (account: IBatchCreateAccount) => ({
      onPress: () => {
        const checkedState: ICheckedState = getAccountCheckedState(account);
        selectCheckBox({
          val: !checkedState,
          accountsToSelect: [account],
        });
      },
    }),
    [getAccountCheckedState, selectCheckBox],
  );

  const extraData = useMemo(
    () => [totalCount, balanceMap],
    [totalCount, balanceMap],
  );

  const previewErrorMessage = useMemo(
    () => formatBatchCreatePreviewError(previewError, intl),
    [intl, previewError],
  );

  const shouldShowError = useMemo(() => {
    if (previewError && !isLoading) {
      return true;
    }
    return false;
  }, [previewError, isLoading]);

  const tableView = useMemo(() => {
    // return null;
    return (
      <Table
        onRow={onRow}
        rowProps={{
          gap: rowGap,
          px: '$3',
          mx: '$2',
          minHeight: '$12',
        }}
        estimatedItemSize="$12"
        headerRowProps={{ py: '$2', minHeight: 36 }}
        showSkeleton={isLoading}
        // showSkeleton
        skeletonCount={3}
        dataSource={accounts}
        columns={columns as any}
        extraData={extraData}
        keyExtractor={(item) => item.id}
      />
    );
  }, [accounts, columns, extraData, isLoading, onRow, rowGap]);

  return (
    <Page scrollEnabled safeAreaEnabled>
      <Page.Header
        title={intl.formatMessage({
          id: ETranslations.global_manage_accounts,
        })}
        dismissOnOverlayPress={false}
        headerRight={headerRight}
      />
      <Page.Body>
        {shouldShowError ? (
          <Stack
            testID="batch-create-account-preview-loading-icon"
            height={500}
            flexDirection="column"
            justifyContent="center"
            alignItems="center"
          >
            <Stack maxWidth="$64">
              <SizableText size="$headingXl" mb="$2" textAlign="center">
                {intl.formatMessage({
                  id: ETranslations.global_an_error_occurred,
                })}
              </SizableText>
              <SizableText
                textAlign="center"
                size="$bodyLg"
                mb="$6"
                color="$textSubdued"
              >
                {previewErrorMessage}
              </SizableText>
              <XStack justifyContent="center">
                <Button
                  testID="account-manager-btn"
                  width="auto"
                  variant="primary"
                  onPress={() => {
                    void run();
                  }}
                >
                  {intl.formatMessage({ id: ETranslations.global_retry })}
                </Button>
              </XStack>
            </Stack>
          </Stack>
        ) : (
          tableView
        )}
      </Page.Body>
      <Page.Footer>
        <Page.FooterActions
          onConfirmText={`${intl.formatMessage({
            id: ETranslations.global_confirm,
          })}${totalCountEstimate}`}
          confirmButtonProps={{
            disabled: (() => {
              if (isLoading) {
                return true;
              }
              if (totalCount <= 0) {
                return true;
              }
              return false;
            })(),
          }}
          onConfirm={async () => {
            if (!deriveType) {
              return;
            }
            setPreviewError(undefined);

            const accountsToRemove = Object.values(
              deselectedExistingAccountsRef.current,
            );

            const hasNewAccounts =
              isAdvancedMode ||
              Object.values(normalSelectedIndexes).some(Boolean);

            if (!hasNewAccounts && accountsToRemove.length === 0) {
              return;
            }

            // Remove deselected existing accounts by their indexedAccount
            if (accountsToRemove.length > 0) {
              for (const account of accountsToRemove) {
                if (account.indexedAccountId) {
                  const indexedAccount =
                    await backgroundApiProxy.serviceAccount.getIndexedAccount({
                      id: account.indexedAccountId,
                    });
                  await backgroundApiProxy.serviceAccount.removeAccount({
                    indexedAccount,
                  });
                }
              }
            }

            // Create new accounts if any selected
            if (hasNewAccounts) {
              let advancedParams:
                | IBatchBuildAccountsAdvancedFlowParams
                | undefined;
              let normalParams: IBatchBuildAccountsNormalFlowParams | undefined;
              if (isAdvancedMode) {
                advancedParams = {
                  walletId,
                  networkId,
                  deriveType,
                  fromIndex: beginIndex,
                  toIndex: endIndex,
                  excludedIndexes: {
                    ...advanceExcludedIndexes,
                    ...deselectedExistingIndexes,
                  },
                  saveToDb: true,
                  hideCheckingDeviceLoading: true,
                  showUIProgress: true,
                };
              } else {
                normalParams = {
                  walletId,
                  networkId,
                  deriveType,
                  indexes: Object.entries(normalSelectedIndexes)
                    .filter(([, v]) => v)
                    .map(([k]) => parseInt(k, 10)),
                  saveToDb: true,
                  hideCheckingDeviceLoading: true,
                  showUIProgress: true,
                };
              }
              if (!normalParams && !advancedParams) {
                throw new OneKeyLocalError(
                  'startBatchCreateAccountsFlow params is undefined',
                );
              }

              showBatchCreateAccountProcessingDialog({
                navigation,
              });
              await timerUtils.wait(600);

              try {
                const result =
                  await backgroundApiProxy.serviceBatchCreateAccount.startBatchCreateAccountsFlowForUserCreation(
                    isAdvancedMode
                      ? {
                          mode: 'advanced',
                          saveToCache: true,
                          params: checkIsDefined(advancedParams),
                        }
                      : {
                          mode: 'normal',
                          saveToCache: true,
                          params: checkIsDefined(normalParams),
                        },
                  );

                if (result?.accountsForCreate) {
                  setEditMode(false);
                }
              } catch (error) {
                console.log(error);
                throw error;
              }
            } else {
              // Only removals, navigate back
              setEditMode(false);
              navigation.pop();
            }
          }}
        >
          <Stack
            $gtMd={{
              mr: '$3',
              flex: 1,
            }}
            $md={{
              mb: '$3',
            }}
            flexDirection="row"
            alignItems="center"
          >
            {/* Let the select-all block yield to a wide pager on narrow
                screens instead of pushing the settings and pager controls
                past the footer edge; the label wraps rather than clipping. */}
            <Stack flexShrink={1} minWidth={0}>
              <Checkbox
                testID="account-manager-checkbox"
                labelContainerProps={{ flexShrink: 1 }}
                onChange={(val) => {
                  selectCheckBox({
                    val,
                    accountsToSelect: accounts,
                  });
                }}
                label={intl.formatMessage({
                  // selectAll
                  id: ETranslations.global_generate_amount_select,
                })}
                value={(() => {
                  let allChecked = true;
                  let allUnchecked = true;

                  for (const account of accounts) {
                    const state = getAccountCheckedState(account);
                    if (state) {
                      allUnchecked = false;
                    } else {
                      allChecked = false;
                    }
                  }

                  if (accounts.length === 0) {
                    return false;
                  }
                  if (allChecked) return true;
                  if (allUnchecked) return false;
                  return 'indeterminate';
                })()}
              />
            </Stack>
            <Stack flex={1} />
            <IconButton
              testID="account-manager-state-icon-btn"
              icon="SliderThreeOutline"
              mr="$3"
              borderRadius="$2"
              onPress={async () => {
                showBatchCreateAccountPreviewAdvancedDialog({
                  networkId,
                  defaultFrom: from,
                  defaultCount: count,
                  defaultDeriveType: deriveType,
                  async onSubmit(values) {
                    if (values) enableAdvancedMode(values);
                  },
                });
              }}
            />
            <ButtonGroup disabled={isLoading}>
              <ButtonGroup.Item
                testID="batch-create-account-preview-page-prev"
                opacity={1}
                onPress={() => {
                  setPageNumber(Math.max(1, page - 1));
                }}
                maxWidth={42}
                disabled={page < 2}
              >
                <Icon
                  name="ChevronLeftSmallOutline"
                  ml="$1"
                  size="$5"
                  style={
                    platformEnv.isNative
                      ? undefined
                      : {
                          transform: 'scale(1.4)',
                        }
                  }
                  opacity={page < 2 || isLoading ? 0.5 : undefined}
                />
              </ButtonGroup.Item>
              <ButtonGroup.Item
                testID="batch-create-account-preview-page-number"
                opacity={1}
                px="$3"
                onPress={() => {
                  showBatchCreateAccountPreviewPageNumberDialog({
                    page,
                    confirmButtonProps: {
                      testID:
                        'batch-create-account-preview-page-number-confirm-button',
                    },
                    onSubmit: async (values) => {
                      if (!isNil(values?.page)) {
                        setPageNumber(values.page);
                      }
                    },
                  });
                }}
              >
                <Stack height={38} justifyContent="center">
                  <SizableText
                    lineHeight={38}
                    opacity={isLoading ? 0.5 : undefined}
                    size="$bodyLgMedium"
                  >
                    {page}
                  </SizableText>
                </Stack>
              </ButtonGroup.Item>
              <ButtonGroup.Item
                testID="batch-create-account-preview-page-next"
                opacity={1}
                onPress={() => {
                  setPageNumber(page + 1);
                }}
                maxWidth={42}
              >
                <Icon
                  style={
                    platformEnv.isNative
                      ? undefined
                      : {
                          transform: 'scale(1.4)',
                        }
                  }
                  name="ChevronRightSmallOutline"
                  mr="$1"
                  opacity={isLoading ? 0.5 : undefined}
                />
              </ButtonGroup.Item>
            </ButtonGroup>
          </Stack>
        </Page.FooterActions>
      </Page.Footer>
    </Page>
  );
}

export default function BatchCreateAccountPreview({
  route,
}: IPageScreenProps<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.BatchCreateAccountPreview
>) {
  const { walletId, networkId: defaultNetworkId, from, count } = route.params;
  return (
    <AccountSelectorProviderMirror
      enabledNum={[0]}
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
    >
      <BatchCreateAccountPreviewPage
        walletId={walletId}
        defaultNetworkId={defaultNetworkId}
        defaultCount={count}
        defaultFrom={from}
      />
    </AccountSelectorProviderMirror>
  );
}
