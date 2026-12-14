import { type ReactNode, useCallback, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  Icon,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  perpsActiveAccountAtom,
  perpsActiveAccountStatusAtom,
  useHyperLiquidAgentPasswordStatusAtom,
  usePerpsAbstractionModeAtom as usePerpsAbstractionMode,
  usePerpsActiveAccountStatusAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type {
  IPerpsActiveAccountStatusAtom,
  IPerpsSigningMode,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { getPerpsOrderPanelEnableTradingSteps } from '../../../utils/perpsOrderPanelEnableTrading';
import { getTradingButtonStyleProps } from '../../../utils/styleUtils';
import {
  CONTEXTUAL_ARTICLE_IDS,
  buildHelpUrl,
  openGuideUrl,
} from '../../Guide/perpGuideData';
import {
  PERP_MOBILE_DIALOG_CONTENT_CONTAINER_PROPS,
  usePerpDialogButtonSize,
} from '../../PerpDialogLayout';

import type {
  IEnableTradingWithDepositFallbackResult,
  IRequestEnableTradingWithDepositFallbackOptions,
} from '../../../hooks/useEnableTradingWithDepositFallback';
import type { IPerpsOrderPanelEnableTradingStep } from '../../../utils/perpsOrderPanelEnableTrading';

type IEnableTradingStepsDialogConfirmContext = {
  signing: NonNullable<
    IRequestEnableTradingWithDepositFallbackOptions['signing']
  >;
  closeDialog: () => void;
};

type IEnableTradingStepsDialogConfirm = (
  context: IEnableTradingStepsDialogConfirmContext,
) => Promise<IEnableTradingWithDepositFallbackResult | undefined>;

function getEnableTradingStepDescription(
  step: IPerpsOrderPanelEnableTradingStep,
): ETranslations | undefined {
  switch (step.key) {
    case 'password':
      return step.labelId;
    case 'builderFee':
      return ETranslations.perp_enable_trading_steps_builder_fee__desc;
    case 'agentRemoval':
      return ETranslations.perp_enable_trading_steps_agent_removal__desc;
    case 'agent':
      return ETranslations.perp_enable_trading_steps_agent__desc;
    case 'abstraction':
      return ETranslations.perp_enable_trading_steps_abstraction__desc;
    default:
      return undefined;
  }
}

function isEnableTradingConfirmationStep(
  step: IPerpsOrderPanelEnableTradingStep,
) {
  return step.requiresSignature || step.key === 'password';
}

function renderEnableTradingSummaryUnderline(chunks: ReactNode) {
  return (
    <SizableText
      display="inline-flex"
      size="$bodyMd"
      color="$textSubdued"
      textDecorationLine="underline"
    >
      {chunks}
    </SizableText>
  );
}

function matchesEnableAccount(
  initial: IPerpsActiveAccountStatusAtom,
  live: IPerpsActiveAccountStatusAtom,
) {
  return (
    !!initial.accountAddress &&
    initial.accountAddress.toLowerCase() ===
      live.accountAddress?.toLowerCase() &&
    initial.details?.signingMode === live.details?.signingMode
  );
}

function useTradingSteps(
  initialAccountStatus: IPerpsActiveAccountStatusAtom,
  signingMode?: IPerpsSigningMode,
) {
  const [liveAccountStatus] = usePerpsActiveAccountStatusAtom();
  const [abstractionMode] = usePerpsAbstractionMode();
  const [passwordStatus] = useHyperLiquidAgentPasswordStatusAtom();
  const accountStatus = matchesEnableAccount(
    initialAccountStatus,
    liveAccountStatus,
  )
    ? liveAccountStatus
    : initialAccountStatus;
  return useMemo(
    () =>
      getPerpsOrderPanelEnableTradingSteps(accountStatus, {
        signingMode,
        abstractionMode,
        passwordStatus,
      }),
    [abstractionMode, accountStatus, passwordStatus, signingMode],
  );
}

function EnableTradingStepsContent({
  initialAccountStatus,
  signingMode,
  onOpenGuide,
  onConfirm,
}: {
  initialAccountStatus: IPerpsActiveAccountStatusAtom;
  signingMode?: IPerpsSigningMode;
  onOpenGuide: () => void;
  onConfirm: () => Promise<void>;
}) {
  const intl = useIntl();
  const dialogButtonSize = usePerpDialogButtonSize();
  const [isConfirming, setIsConfirming] = useState(false);
  const buttonStyleProps = getTradingButtonStyleProps('long');
  const steps = useTradingSteps(initialAccountStatus, signingMode);
  const confirmationSteps = useMemo(
    () => steps.filter(isEnableTradingConfirmationStep),
    [steps],
  );
  const handleConfirm = useCallback(async () => {
    if (isConfirming) {
      return;
    }
    setIsConfirming(true);
    try {
      await onConfirm();
    } finally {
      setIsConfirming(false);
    }
  }, [isConfirming, onConfirm]);

  return (
    <YStack gap="$6" p="$1">
      <YStack gap="$4">
        {confirmationSteps.length ? (
          <YStack gap="$3">
            {confirmationSteps.map((step, index) => {
              const descriptionId = getEnableTradingStepDescription(step);

              return (
                <XStack key={step.key} gap="$2.5" alignItems="center">
                  <XStack
                    width={18}
                    height={18}
                    borderRadius={999}
                    alignItems="center"
                    justifyContent="center"
                    bg="$bgStrong"
                    flexShrink={0}
                  >
                    <SizableText size="$bodyXsMedium" color="$text">
                      {index + 1}
                    </SizableText>
                  </XStack>
                  {descriptionId ? (
                    <SizableText size="$bodyMd" color="$text">
                      {intl.formatMessage({
                        id: descriptionId,
                      })}
                    </SizableText>
                  ) : null}
                </XStack>
              );
            })}
          </YStack>
        ) : null}
      </YStack>

      <YStack gap="$3">
        <XStack
          gap="$1"
          alignItems="center"
          onPress={onOpenGuide}
          cursor="default"
        >
          <Icon name="QuestionmarkOutline" size="$3.5" color="$iconSubdued" />
          <SizableText
            size="$bodySm"
            color="$textSubdued"
            hoverStyle={{ opacity: 0.8 }}
            pressStyle={{ opacity: 0.7 }}
          >
            {intl.formatMessage({
              id: ETranslations.perp_guide_article_introduction,
            })}
          </SizableText>
        </XStack>

        <Button
          testID="perp-enable-trading-steps-continue"
          width="100%"
          variant="primary"
          size={dialogButtonSize}
          onPress={handleConfirm}
          loading={isConfirming}
          disabled={isConfirming}
          {...buttonStyleProps}
          childrenAsText={false}
        >
          <SizableText size="$bodyMdMedium" color={buttonStyleProps.textColor}>
            {intl.formatMessage({
              id: ETranslations.global_continue,
            })}
          </SizableText>
        </Button>
      </YStack>
    </YStack>
  );
}

function EnableTradingStepsHeader({
  initialAccountStatus,
  signingMode,
}: {
  initialAccountStatus: IPerpsActiveAccountStatusAtom;
  signingMode?: IPerpsSigningMode;
}) {
  const intl = useIntl();
  const steps = useTradingSteps(initialAccountStatus, signingMode);
  const signatureCount = steps.filter((step) => step.requiresSignature).length;

  return (
    <Dialog.Header>
      <Dialog.Title>
        {intl.formatMessage({
          id: ETranslations.perp_trade_button_enable_trading,
        })}
      </Dialog.Title>
      <SizableText size="$bodyMd" color="$textSubdued" mt="$1.5">
        {intl.formatMessage(
          {
            id: ETranslations.perp_enable_trading_steps_summary_v2__desc,
          },
          {
            count: signatureCount,
            underline: renderEnableTradingSummaryUnderline,
          },
        )}
      </SizableText>
    </Dialog.Header>
  );
}

export async function showEnableTradingStepsDialog({
  accountStatus,
  signingMode = accountStatus.details?.signingMode,
  onConfirm,
}: {
  accountStatus: IPerpsActiveAccountStatusAtom;
  signingMode?: IPerpsSigningMode;
  onConfirm: IEnableTradingStepsDialogConfirm;
}): Promise<IEnableTradingWithDepositFallbackResult | undefined> {
  const { accountId, accountAddress } = await perpsActiveAccountAtom.get();
  if (
    !accountId ||
    !accountAddress ||
    !signingMode ||
    accountAddress.toLowerCase() !== accountStatus.accountAddress?.toLowerCase()
  ) {
    return undefined;
  }
  try {
    if (signingMode !== 'main') {
      await errorToastUtils.withErrorAutoToast(() =>
        backgroundApiProxy.servicePassword.refreshHyperLiquidAgentPasswordStatus(),
      );
    }
  } catch {
    return undefined;
  }

  return new Promise((resolve) => {
    let settled = false;
    const settle = (
      value: IEnableTradingWithDepositFallbackResult | undefined,
    ) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };

    const dialogInstance = Dialog.show({
      disableDrag: true,
      dismissOnOverlayPress: false,
      showExitButton: true,
      renderContent: (
        <>
          <EnableTradingStepsHeader
            initialAccountStatus={accountStatus}
            signingMode={signingMode}
          />
          <EnableTradingStepsContent
            initialAccountStatus={accountStatus}
            signingMode={signingMode}
            onOpenGuide={() => {
              void dialogInstance.close();
              setTimeout(() => {
                openGuideUrl(
                  buildHelpUrl(
                    `articles/${CONTEXTUAL_ARTICLE_IDS.enableTrading}`,
                  ),
                );
              }, 150);
            }}
            onConfirm={async () => {
              const closeDialog = () => {
                void dialogInstance.close();
              };
              let result: IEnableTradingWithDepositFallbackResult | undefined;
              try {
                if (
                  !matchesEnableAccount(
                    accountStatus,
                    await perpsActiveAccountStatusAtom.get(),
                  )
                ) {
                  settle(undefined);
                  closeDialog();
                  return;
                }
                if (signingMode !== 'main') {
                  await errorToastUtils.withErrorAutoToast(() =>
                    backgroundApiProxy.servicePassword.promptHyperLiquidAgentPasswordSetupOrVerify(),
                  );
                }
              } catch {
                return;
              }
              try {
                result = await onConfirm({
                  closeDialog,
                  signing: {
                    accountId,
                    accountAddress,
                    mode: signingMode,
                    requireCurrentMode: true,
                  },
                });
              } catch {
                result = undefined;
              }
              if (result?.shouldContinue === false) {
                settle(result);
                return;
              }
              if (result) {
                settle(result);
                closeDialog();
                return;
              }
              settle(undefined);
              closeDialog();
            }}
          />
        </>
      ),
      contentContainerProps: PERP_MOBILE_DIALOG_CONTENT_CONTAINER_PROPS,
      showFooter: false,
      onClose: () => {
        settle(undefined);
      },
    });
  });
}
