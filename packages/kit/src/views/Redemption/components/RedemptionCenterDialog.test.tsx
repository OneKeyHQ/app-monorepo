/** @jest-environment jsdom */

import type { ReactElement, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { showRedemptionCenterDialog } from './RedemptionCenterDialog';

const mockResolve = jest.fn();
const mockRedeem = jest.fn();
const mockLogin = jest.fn();
const mockPushModal = jest.fn();
const mockClose = jest.fn(async () => undefined);
const mockSuccessDialog = jest.fn();
let mockContent: ReactElement;

const mockRecordRecent = jest.fn<void, [string]>();
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const { Controller, FormProvider, useForm, useFormContext } =
    jest.requireActual('react-hook-form') as typeof import('react-hook-form');
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const Form = ({ form, children }: any) => (
    <FormProvider {...form}>{children}</FormProvider>
  );
  Form.Field = function Field({ name }: { name: string }) {
    const { control } = useFormContext();
    return (
      <Controller
        name={name}
        control={control}
        render={({ field, fieldState }) => (
          <>
            <input aria-label="code" {...field} />
            <p data-testid="error">{fieldState.error?.message}</p>
          </>
        )}
      />
    );
  };
  // Closes unless the handler prevented it, like the real footer.
  const Footer = ({
    onConfirm,
    confirmButtonProps,
  }: {
    onConfirm: (params: { preventClose: () => void }) => Promise<void>;
    confirmButtonProps: { disabled: boolean };
  }) => (
    <button
      type="button"
      disabled={confirmButtonProps.disabled}
      onClick={async () => {
        let prevented = false;
        await onConfirm({
          preventClose: () => {
            prevented = true;
          },
        });
        if (!prevented) void mockClose();
      }}
    >
      redeem
    </button>
  );
  return {
    // Every @onekeyhq/components path resolves to this mock, hooks/useForm too.
    useForm,
    Button: Box,
    Dialog: {
      Footer,
      show: ({ renderContent }: { renderContent: ReactElement }) => {
        mockContent = renderContent;
        return { close: mockClose };
      },
    },
    Form,
    Icon: Box,
    Input: () => null,
    SizableText: Box,
    Stack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceReferralCode: {
      resolveRedemptionCode: (params: unknown) =>
        mockResolve(params) as unknown,
      redeemCode: (params: unknown) => mockRedeem(params) as unknown,
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth', () => ({
  useOneKeyAuth: () => ({
    isLoggedIn: false,
    loginOneKeyId: () => mockLogin() as unknown,
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/RecentFeatures/utils/recordRecentFeature',
  () => ({
    recordRecentFeature: (id: string) => {
      mockRecordRecent(id);
    },
  }),
);
jest.mock('./RedemptionSuccessDialog', () => ({
  showRedemptionSuccessDialog: (params: unknown) => {
    mockSuccessDialog(params);
  },
}));

const OLD_CODE = 'OLD-CODE';
const NEW_CODE = 'NEW-CODE';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const type = (code: string) =>
  fireEvent.change(screen.getByLabelText('code'), { target: { value: code } });

const flush = () =>
  act(async () => {
    await new Promise((res) => {
      setTimeout(res, 0);
    });
  });

async function redeem(code: string) {
  type(code);
  await flush();
  fireEvent.click(screen.getByText('redeem'));
  await flush();
}

const resolved = (type_: string, extra: object = {}) => ({
  success: true,
  data: { type: type_, prizeCampaign: null, btcReward: null, ...extra },
});

beforeEach(() => {
  jest.clearAllMocks();
  showRedemptionCenterDialog();
  render(mockContent);
});

it('notes itself as a recent feature, as it has no page', () => {
  expect(mockRecordRecent.mock.calls).toEqual([['redeem']]);
});

describe('changing the code while the previous one is checked', () => {
  it.each([
    ['an error', { success: false, error: { code: 100_701, message: 'bad' } }],
    ['a prize form', resolved('prizeCampaign', { prizeCampaign: {} })],
    ['a BTC flow', resolved('btcReward', { btcReward: {} })],
    ['a login', resolved('rebateLevel')],
  ])('drops %s of the old code', async (_name, result) => {
    const pending = deferred<unknown>();
    mockResolve.mockReturnValueOnce(pending.promise);
    await redeem(OLD_CODE);
    type(NEW_CODE);
    pending.resolve(result);
    await flush();

    expect(screen.getByTestId('error').textContent).toBe('');
    expect(mockPushModal).not.toHaveBeenCalled();
    expect(mockLogin).not.toHaveBeenCalled();
    expect(mockClose).not.toHaveBeenCalled();
    expect(mockResolve).toHaveBeenCalledTimes(1);

    // The new code is checked only when it is submitted.
    mockResolve.mockResolvedValueOnce(
      resolved('prizeCampaign', { prizeCampaign: { campaignId: 'new' } }),
    );
    await redeem(NEW_CODE);
    expect(mockResolve).toHaveBeenLastCalledWith({ code: NEW_CODE });
    expect(mockPushModal).toHaveBeenCalledTimes(1);
  });

  it.each(['rebateLevel', 'prime'])(
    'does not redeem the old %s code after the login',
    async (codeType) => {
      const login = deferred<void>();
      mockResolve.mockResolvedValueOnce(resolved(codeType));
      mockLogin.mockReturnValueOnce(login.promise);
      await redeem(OLD_CODE);
      type(NEW_CODE);
      login.resolve();
      await flush();

      expect(mockLogin).toHaveBeenCalledTimes(1);
      expect(mockRedeem).not.toHaveBeenCalled();
      expect(mockClose).not.toHaveBeenCalled();
    },
  );

  it('does not show a failed redeem of the old code under the new one', async () => {
    const pending = deferred<unknown>();
    mockResolve.mockResolvedValueOnce(resolved('rebateLevel'));
    mockRedeem.mockReturnValueOnce(pending.promise);
    await redeem(OLD_CODE);
    type(NEW_CODE);
    pending.resolve({ success: false, error: { message: 'bad' } });
    await flush();

    expect(screen.getByTestId('error').textContent).toBe('');
    expect(mockClose).not.toHaveBeenCalled();
  });
});

it('shows the error under the code it belongs to', async () => {
  mockResolve.mockResolvedValueOnce({
    success: false,
    error: { code: 100_701, message: 'bad' },
  });
  await redeem(` ${OLD_CODE} `);
  expect(screen.getByTestId('error').textContent).toBe('bad');
  expect(mockClose).not.toHaveBeenCalled();
});

it('redeems the code after the login when it did not change', async () => {
  mockResolve.mockResolvedValueOnce(resolved('rebateLevel'));
  mockRedeem.mockResolvedValueOnce({ success: true });
  await redeem(OLD_CODE);
  expect(mockRedeem).toHaveBeenCalledWith({ code: OLD_CODE });
  expect(mockSuccessDialog).toHaveBeenCalledTimes(1);
});
