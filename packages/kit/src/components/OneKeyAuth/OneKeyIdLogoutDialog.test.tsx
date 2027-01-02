/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, renderHook, waitFor } from '@testing-library/react';

import { EOAuthSocialLoginProvider } from '@onekeyhq/shared/src/consts/authConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IExecuteIdentityExitParams,
  IIdentityExitPlan,
  IIdentityExitReceipt,
} from '@onekeyhq/shared/types/prime/identityExitTypes';

import { getOneKeyIdLogoutDialogContent } from './oneKeyIdLogoutDialogContent';
import { useIdentityExitFlow } from './useIdentityExitFlow';

import type { IntlShape } from 'react-intl';

type IReadyIdentityExitPlan = Extract<IIdentityExitPlan, { status: 'ready' }>;

const requiredKeylessRecoveryDescription =
  'required-keyless-recovery-description';

const mockPrepare = jest.fn<Promise<IIdentityExitPlan>, []>();
const mockExecute = jest.fn<
  Promise<IIdentityExitReceipt>,
  [IExecuteIdentityExitParams]
>();
const mockToast = jest.fn<void, [unknown]>();
const mockShowDialog = jest.fn(
  ({
    onClose,
  }: {
    onClose: () => void;
    description: string;
    renderContent: ReactNode;
  }) => ({ close: onClose }),
);

jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'en',
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { prime: { subscription: { onekeyIdLogout: jest.fn() } } },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useDevSettingsPersistAtom: () => [{ enabled: false }],
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceIdentityExit: {
      prepareIdentityExit: () => mockPrepare(),
      executeIdentityExit: (params: IExecuteIdentityExitParams) =>
        mockExecute(params),
    },
  },
}));
jest.mock('@onekeyhq/components', () => ({
  Toast: { error: (options: unknown) => mockToast(options) },
  Checkbox: ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value: boolean;
    onChange: (value: boolean) => void;
  }) => (
    <input
      type="checkbox"
      aria-label={label}
      checked={value}
      onChange={(event) => onChange(event.target.checked)}
    />
  ),
  Dialog: {
    show: (options: Parameters<typeof mockShowDialog>[0]) =>
      mockShowDialog(options),
    Footer: ({
      confirmButtonProps,
      onConfirm,
    }: {
      confirmButtonProps: { disabled: boolean };
      onConfirm: (params: {
        preventClose: () => void;
        close: () => void;
      }) => Promise<void>;
    }) => (
      <button
        type="button"
        disabled={confirmButtonProps.disabled}
        onClick={() =>
          void onConfirm({
            preventClose: () => undefined,
            close: mockShowDialog.mock.calls[0][0].onClose,
          })
        }
      >
        Confirm
      </button>
    ),
  },
}));

const intl = {
  formatMessage: ({ id }: { id: string }) =>
    id === ETranslations.log_out_wallet_desc
      ? requiredKeylessRecoveryDescription
      : id,
} as unknown as IntlShape;

function buildPlan(
  presentation: IReadyIdentityExitPlan['presentation'],
  confirmation: IReadyIdentityExitPlan['confirmation'] = {
    type: 'keylessRemovalAcknowledgement',
    expectedKeylessRetired: false,
  },
): IReadyIdentityExitPlan {
  return {
    status: 'ready',
    planId: 'identity-exit-plan' as IReadyIdentityExitPlan['planId'],
    expiresAt: Date.now() + 60_000,
    presentation,
    confirmation,
  };
}

describe('getOneKeyIdLogoutDialogContent', () => {
  test.each<IReadyIdentityExitPlan['presentation']>([
    { type: 'switchEnvironment' },
    {
      type: 'keylessOnly',
      currentProvider: EOAuthSocialLoginProvider.Google,
    },
    {
      type: 'linkedOneKeyIdAndKeyless',
      currentProvider: EOAuthSocialLoginProvider.Google,
    },
    {
      type: 'switchOAuthProvider',
      currentProvider: EOAuthSocialLoginProvider.Google,
      nextProvider: EOAuthSocialLoginProvider.Apple,
      effect: 'keylessOnly',
    },
    {
      type: 'recoverMalformedKeyless',
      nextProvider: EOAuthSocialLoginProvider.Apple,
      oneKeyIdWillBeLoggedOut: false,
    },
  ])(
    'always includes the required recovery description for $type',
    (presentation) => {
      const content = getOneKeyIdLogoutDialogContent({
        intl,
        plan: buildPlan(presentation),
      });

      expect(content.description).toContain(requiredKeylessRecoveryDescription);
      expect(content.checkboxLabel).toBe(
        ETranslations.log_out_wallet_checkbox_label,
      );
      expect(
        content.description.split(requiredKeylessRecoveryDescription),
      ).toHaveLength(2);
    },
  );

  test('reuses the combined logout content for environment switches', () => {
    expect(
      getOneKeyIdLogoutDialogContent({
        intl,
        plan: buildPlan({ type: 'switchEnvironment' }),
      }),
    ).toEqual(
      getOneKeyIdLogoutDialogContent({
        intl,
        plan: buildPlan({
          type: 'linkedOneKeyIdAndKeyless',
          currentProvider: EOAuthSocialLoginProvider.Google,
        }),
      }),
    );
  });

  test('does not add the Keyless recovery description to a normal logout', () => {
    const content = getOneKeyIdLogoutDialogContent({
      intl,
      plan: buildPlan({ type: 'oneKeyIdOnly' }, { type: 'normal' }),
    });

    expect(content.checkboxLabel).toBeUndefined();
    expect(content.description).not.toContain(
      requiredKeylessRecoveryDescription,
    );
  });

  test('switches to non-recoverable warning copy when Keyless cloud recovery is retired', () => {
    const content = getOneKeyIdLogoutDialogContent({
      intl,
      plan: buildPlan(
        {
          type: 'keylessOnly',
          currentProvider: EOAuthSocialLoginProvider.Google,
        },
        { type: 'keylessRemovalAcknowledgement', expectedKeylessRetired: true },
      ),
    });

    expect(content.description).toContain('cannot be recovered');
    expect(content.checkboxLabel).toContain('cannot be recovered');
    expect(content.description).not.toContain(
      requiredKeylessRecoveryDescription,
    );
  });
});

describe('Keyless removal through useIdentityExitFlow', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([false, true])(
    'binds the checked warning to the plan (retired=%s)',
    async (retired) => {
      const plan = buildPlan(
        {
          type: 'keylessOnly',
          currentProvider: EOAuthSocialLoginProvider.Google,
        },
        {
          type: 'keylessRemovalAcknowledgement',
          expectedKeylessRetired: retired,
        },
      );
      mockPrepare.mockResolvedValue(plan);
      mockExecute.mockResolvedValue(
        retired
          ? {
              status: 'completed',
              oneKeyIdLoggedOut: false,
              removedWalletId: 'hd-keyless-1',
            }
          : {
              status: 'blocked',
              code: 'STATE_CHANGED',
              reason: 'keylessRecoveryRetired',
              message: 'Please confirm again.',
            },
      );
      const onCompletedReceipt = jest.fn();
      const { result } = renderHook(() => useIdentityExitFlow());
      const outcome = result.current.run(
        {
          type: 'removeKeyless',
          expectedWalletId: 'hd-keyless-1',
          scene: 'accountSelector',
        },
        { onCompletedReceipt },
      );
      await waitFor(() => expect(mockShowDialog).toHaveBeenCalledTimes(1));
      const { renderContent, description } = mockShowDialog.mock.calls[0][0];
      const { getByRole } = render(renderContent);
      const button = getByRole('button');
      expect(button).toHaveProperty('disabled', true);
      fireEvent.click(button);
      expect(mockExecute).not.toHaveBeenCalled();
      expect(description).toContain(
        retired ? 'cannot be recovered' : ETranslations.log_out_wallet_desc,
      );
      fireEvent.click(
        getByRole('checkbox', {
          name: retired
            ? /cannot be recovered/
            : ETranslations.log_out_wallet_checkbox_label,
        }),
      );
      fireEvent.click(button);
      await expect(outcome).resolves.toMatchObject({
        status: retired ? 'completed' : 'blocked',
      });
      expect(mockExecute).toHaveBeenCalledWith({
        planId: plan.planId,
        acknowledgement: 'keylessWalletRemoval',
      });
      expect(onCompletedReceipt).toHaveBeenCalledTimes(retired ? 1 : 0);
      if (!retired) {
        expect(mockToast).toHaveBeenCalledWith({
          title: ETranslations.global_review_again,
          message: expect.stringContaining('cannot be recovered'),
        });
      }
    },
  );
});
