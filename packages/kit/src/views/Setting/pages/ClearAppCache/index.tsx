import { useIntl } from 'react-intl';

import {
  Checkbox,
  Dialog,
  Form,
  Image,
  Page,
  Stack,
  Toast,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import { useForm } from '@onekeyhq/components/src/hooks/useForm';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { SettingTestIDs } from '@onekeyhq/kit/src/views/Setting/testIDs';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IClearCacheOnAppState } from '@onekeyhq/shared/types/setting';

import { SETTINGS_PAGE_BODY_INSET_X } from '../Tab/settingsSurface';

import { confirmClearOneKeyIdCache } from './confirmClearOneKeyIdCache';

export default function ClearAppCache() {
  const intl = useIntl();
  const form = useForm({
    defaultValues: {
      oneKeyId: false,
      tokenAndNFT: true,
      transactionHistory: true,
      swapHistory: true,
      browserCache: true,
      appUpdateCache: true,
      browserHistory: false,
      connectSites: false,
      signatureRecord: false,
      customToken: false,
      customRpc: false,
      customNetworkFee: false,
      serverNetworks: false,
      perpsData: false,
    } as IClearCacheOnAppState,
  });
  const { copyText } = useClipboard();

  const values = form.watch();
  const disabled = !Object.values(values).some((o) => Boolean(o));
  return (
    <Page testID={SettingTestIDs.clearAppCachePage} scrollEnabled>
      <Page.Header
        title={intl.formatMessage({
          id: ETranslations.settings_clear_cache_on_app,
        })}
      />
      <Page.Body px={SETTINGS_PAGE_BODY_INSET_X}>
        <Stack px="$5">
          <Form form={form}>
            <YStack>
              {platformEnv.isWebDappMode ? null : (
                <Form.Field name="tokenAndNFT">
                  <Checkbox
                    label={intl.formatMessage({
                      id: ETranslations.settings_token_nft_data,
                    })}
                  />
                </Form.Field>
              )}
              {platformEnv.isWebDappMode ? null : (
                <Form.Field name="transactionHistory">
                  <Checkbox
                    label={intl.formatMessage({
                      id: ETranslations.settings_transaction_history,
                    })}
                  />
                </Form.Field>
              )}
              <Form.Field name="swapHistory">
                <Checkbox
                  label={intl.formatMessage({
                    id: ETranslations.settings_swap_history,
                  })}
                />
              </Form.Field>
              {platformEnv.isWebDappMode ? null : (
                <Form.Field name="browserCache">
                  <Checkbox
                    label={intl.formatMessage({
                      id: ETranslations.settings_browser_cache,
                    })}
                  />
                </Form.Field>
              )}
              {platformEnv.isWebDappMode ? null : (
                <Form.Field name="appUpdateCache">
                  <Checkbox
                    label={intl.formatMessage({
                      id: ETranslations.settings_app_update_cache,
                    })}
                  />
                </Form.Field>
              )}
              {platformEnv.isWebDappMode ? null : (
                <Form.Field name="oneKeyId">
                  <Checkbox
                    testID={SettingTestIDs.clearAppCacheOneKeyIdCheckbox}
                    label={intl.formatMessage({
                      id: ETranslations.prime_onekeyid_log_out,
                    })}
                  />
                </Form.Field>
              )}
              {platformEnv.isWebDappMode ? null : (
                <Form.Field name="browserHistory">
                  <Checkbox
                    label={intl.formatMessage({
                      id: ETranslations.settings_browser_history_bookmarks_pins_risk_dapp_whitelist,
                    })}
                    labelProps={{ flex: 1 } as any}
                  />
                </Form.Field>
              )}
              {platformEnv.isWebDappMode ? null : (
                <Form.Field name="customToken">
                  <Checkbox
                    label={intl.formatMessage({
                      id: ETranslations.manage_token_custom_token_title,
                    })}
                  />
                </Form.Field>
              )}
              {platformEnv.isWebDappMode ? null : (
                <Form.Field name="customRpc">
                  <Checkbox
                    label={intl.formatMessage({
                      id: ETranslations.custom_rpc_title,
                    })}
                  />
                </Form.Field>
              )}
              {platformEnv.isWebDappMode ? null : (
                <Form.Field name="customNetworkFee">
                  <Checkbox
                    label={intl.formatMessage({
                      id: ETranslations.global_custom_network_fee,
                    })}
                  />
                </Form.Field>
              )}
              {platformEnv.isWebDappMode ? null : (
                <Form.Field name="serverNetworks">
                  <Checkbox
                    label={intl.formatMessage({
                      id: ETranslations.clear_build_in_networks_data,
                    })}
                  />
                </Form.Field>
              )}
              {platformEnv.isWebDappMode ? null : (
                <Form.Field name="connectSites">
                  <Checkbox
                    label={intl.formatMessage({
                      id: ETranslations.settings_connected_sites,
                    })}
                  />
                </Form.Field>
              )}
              {platformEnv.isWebDappMode ? null : (
                <Form.Field name="signatureRecord">
                  <Checkbox
                    label={intl.formatMessage({
                      id: ETranslations.settings_signature_record,
                    })}
                  />
                </Form.Field>
              )}
              <Form.Field name="perpsData">
                <Checkbox
                  label={intl.formatMessage({
                    id: ETranslations.global_perp,
                  })}
                />
              </Form.Field>
            </YStack>
          </Form>
        </Stack>
      </Page.Body>
      <Page.Footer
        onCancel={(close) => close()}
        onConfirm={async (close) => {
          if (values) {
            if (
              values.oneKeyId &&
              !(await confirmClearOneKeyIdCache({ intl }))
            ) {
              return;
            }
            const clearResult =
              await backgroundApiProxy.serviceSetting.clearCacheOnApp(values);
            // The native image disk cache (token logos, NFT full-res images,
            // dApp favicons, and DeFi/market icons) is not cleared by
            // clearCacheOnApp, which only clears DB/simpleDb.
            if (values.tokenAndNFT) {
              const {
                invalidateBorrowImagePrewarmCache,
                waitForBorrowImagePrewarmIdle,
              } =
                (await import('@onekeyhq/kit/src/views/Borrow/components/borrowImagePrewarm')) as {
                  invalidateBorrowImagePrewarmCache: () => void;
                  waitForBorrowImagePrewarmIdle: () => Promise<boolean>;
                };
              try {
                await waitForBorrowImagePrewarmIdle();
                if (platformEnv.isNative) {
                  await Promise.all([
                    Image.clearDiskCache(),
                    Image.clearMemoryCache(),
                  ]).catch(() => undefined);
                }
              } finally {
                invalidateBorrowImagePrewarmCache();
              }
            }
            if (clearResult?.appUpdateCacheFailed) {
              Toast.error({
                title: intl.formatMessage({
                  id: ETranslations.settings_app_update_cache,
                }),
                message: intl.formatMessage({
                  id: ETranslations.global_failed,
                }),
              });
            } else if (clearResult?.appUpdateCacheSkipped) {
              Toast.message({
                title: intl.formatMessage({
                  id: ETranslations.app_update_finish_first__msg,
                }),
              });
            } else {
              Toast.success({
                title: intl.formatMessage({
                  id: ETranslations.global_success,
                }),
              });
            }
            if (
              values?.browserCache &&
              (platformEnv.isWeb || platformEnv.isExtension)
            ) {
              if (platformEnv.isRuntimeChrome || platformEnv.isRuntimeEdge) {
                let settingPath = 'chrome://settings/clearBrowserData';
                if (platformEnv.isRuntimeEdge) {
                  settingPath = 'edge://settings/clearBrowserData';
                }
                Dialog.show({
                  title: intl.formatMessage({
                    id: ETranslations.settings_clear_browser_cache,
                  }),
                  description: intl.formatMessage(
                    {
                      id: ETranslations.settings_clear_browser_cache_desc,
                    },
                    { url: settingPath },
                  ),
                  onConfirm: () => {
                    copyText(settingPath);
                    close();
                  },
                  showCancelButton: false,
                  confirmButtonProps: {
                    variant: 'primary',
                    size: 'large',
                    icon: 'Copy3Outline',
                  },
                  onConfirmText: intl.formatMessage({
                    id: ETranslations.global_copy,
                  }),
                });
              } else {
                Dialog.show({
                  title: intl.formatMessage({
                    id: ETranslations.settings_clear_browser_cache,
                  }),
                  description: intl.formatMessage({
                    id: ETranslations.settings_clear_browser_cache_desc2,
                  }),
                  showCancelButton: false,
                  confirmButtonProps: {
                    variant: 'primary',
                    size: 'large',
                    icon: 'Copy1Outline',
                  },
                  onConfirm: () => {
                    close();
                  },
                });
              }
            } else {
              close();
            }
          }
        }}
        confirmButtonProps={{
          disabled,
        }}
      />
    </Page>
  );
}
