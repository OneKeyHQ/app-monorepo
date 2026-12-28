/** @jest-environment jsdom */

import type { ReactElement, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { Toast } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IPrizeClaimConfig,
  IPrizeClaimField,
} from '@onekeyhq/shared/src/referralCode/prizeClaim';

import PrizeClaimPage from './PrizeClaim';

const mockResolve = jest.fn();
const mockSubmit = jest.fn();
const mockReplace = jest.fn();
const mockToast = jest.fn();
// The error toasts on screen.
let mockVisibleToasts: { title: string; onClose?: () => void }[] = [];
const visibleTitles = () => mockVisibleToasts.map(({ title }) => title);
let mockConfig: IPrizeClaimConfig;
let mockDialog:
  | {
      title: string;
      renderContent: ReactElement;
      onConfirm: () => void;
      onClose: () => void;
    }
  | undefined;

jest.mock('react-intl', () => {
  const intl = {
    locale: 'en-US',
    formatMessage: ({ id }: { id: string }, values?: { count: number }) =>
      values ? `${id} ${values.count}` : id,
  };
  return { useIntl: () => intl };
});
jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({ params: { code: 'CODE', config: mockConfig } }),
}));
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual('react') as typeof import('react');
  const { Controller, FormProvider, useForm, useFormContext } =
    jest.requireActual('react-hook-form') as typeof import('react-hook-form');
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const Form = ({ form, children }: any) => (
    <FormProvider {...form}>{children}</FormProvider>
  );
  Form.Field = function Field({ name, rules, children }: any) {
    const { control } = useFormContext();
    return (
      <Controller
        name={name}
        control={control}
        rules={rules}
        render={({ field, fieldState }) => (
          <>
            {React.cloneElement(children, {
              value: field.value,
              onChange: field.onChange,
              hasError: Boolean(fieldState.error),
            })}
            <p>{fieldState.error?.message}</p>
          </>
        )}
      />
    );
  };
  const Input = ({
    testID,
    value,
    error,
    onChange,
    onChangeText,
  }: {
    testID: string;
    value: string;
    error?: boolean;
    onChange?: (text: string) => void;
    onChangeText?: (text: string) => void;
  }) => (
    <input
      data-testid={testID}
      value={value}
      aria-invalid={error}
      onChange={(e) => (onChangeText ?? onChange)?.(e.target.value)}
    />
  );
  const Page = Object.assign(Box, {
    Header: () => null,
    Body: Box,
    Footer: ({ onConfirm }: { onConfirm: () => void }) => (
      <button type="button" onClick={onConfirm}>
        submit
      </button>
    ),
  });
  return {
    // Every @onekeyhq/components path resolves to this mock, hooks/useForm too.
    useForm,
    Checkbox: () => null,
    Dialog: {
      ScrollView: Box,
      show: (params: typeof mockDialog) => {
        mockDialog = params;
      },
    },
    Form,
    Icon: () => null,
    Image: () => null,
    Input,
    Page,
    Select: () => null,
    SizableText: Box,
    Stack: Box,
    TextAreaInput: Input,
    Toast: {
      error: (params: { title: string; onClose?: () => void }) => {
        mockToast({ title: params.title });
        // Like the real one: plain toasts with the same title share a card.
        const shared = mockVisibleToasts.find(
          (item) =>
            item.title === params.title && !item.onClose && !params.onClose,
        );
        const toast = shared ?? params;
        if (!shared) mockVisibleToasts.push(toast);
        return {
          close: () => {
            mockVisibleToasts = mockVisibleToasts.filter(
              (item) => item !== toast,
            );
          },
        };
      },
    },
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceReferralCode: {
      resolveRedemptionCode: (params: unknown) =>
        mockResolve(params) as unknown,
      submitPrizeClaim: (params: unknown) => mockSubmit(params) as unknown,
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => {
  const navigation = {
    replace: (...args: unknown[]) => mockReplace(...args) as unknown,
  };
  return { __esModule: true, default: () => navigation };
});

const field = (
  key: string,
  type: IPrizeClaimField['type'],
  required = false,
): IPrizeClaimField => ({ key, type, label: key, required });

const NAME = field('recipientName', 'text');
const EMAIL = field('email', 'email');
const ADDRESS = field('address', 'address');
const TIMEOUT = { success: false, error: { code: -1, message: 'timeout' } };

const inputOf = (key: string) =>
  screen.getByTestId(`redemption-prize-field-input-${key}`);
const type = (key: string, value: string) =>
  fireEvent.change(inputOf(key), { target: { value } });

function open(
  fields: IPrizeClaimField[],
  kind: IPrizeClaimConfig['prize']['kind'] = 'physical',
  prize: Partial<IPrizeClaimConfig['prize']> = {},
) {
  mockConfig = {
    campaignId: 'c',
    configVersion: 1,
    title: 'Campaign',
    prize: { prizeId: 'p', kind, name: 'Mug', ...prize },
    fields,
    privacyNotice: '',
    successTitle: '',
    endAt: '',
    countries: [{ code: 'US', name: 'United States', dialCode: '+1' }],
  };
  render(<PrizeClaimPage />);
}

const submitForm = () =>
  act(async () => {
    fireEvent.click(screen.getByText('submit'));
  });

// Confirming closes the dialog, so each submit has to open its own.
const confirm = () =>
  act(async () => {
    const dialog = mockDialog;
    mockDialog = undefined;
    expect(dialog).toBeDefined();
    dialog?.onClose();
    dialog?.onConfirm();
  });

beforeEach(() => {
  jest.clearAllMocks();
  mockDialog = undefined;
  mockVisibleToasts = [];
});

describe('confirm dialog title', () => {
  const SHIP = ETranslations.redemption_prize_confirm_ship__title;
  const DETAILS = ETranslations.redemption_prize_confirm_submit__title;
  const CLAIM = ETranslations.redemption_btc_confirm_title;

  it('asks about the address only when one is shown', async () => {
    open([NAME, ADDRESS]);
    type('address-city', 'Testville');
    type('address-line1', '1 Test St');
    await submitForm();
    expect(mockDialog?.title).toBe(SHIP);
  });

  it('asks about the details when an optional address is left empty', async () => {
    open([NAME, ADDRESS]);
    type('recipientName', 'Ann');
    await submitForm();
    expect(mockDialog?.title).toBe(DETAILS);
  });

  it.each([
    ['the prize has no fields', [] as IPrizeClaimField[]],
    ['every field is left empty', [NAME, ADDRESS]],
  ])('names the prize when %s', async (_name, fields) => {
    open(fields);
    await submitForm();
    expect(mockDialog?.title).toBe(CLAIM);
    const { container } = render(mockDialog?.renderContent as ReactElement);
    expect(container.textContent).toBe('Mug');
  });
});

it('names the campaign when the prize has no name', async () => {
  open([], 'physical', { name: undefined });
  await submitForm();
  const { container } = render(mockDialog?.renderContent as ReactElement);
  expect(container.textContent).toBe('Campaign');
});

it('accepts an email with a non-ASCII domain', async () => {
  open([EMAIL], 'infoOnly');
  type('email', 'user@m\u00fcnchen.de');
  await submitForm();
  expect(mockDialog).toBeDefined();
});

it('blocks an email whose domain has an empty part', async () => {
  open([EMAIL], 'infoOnly');
  type('email', 'qa@example..com');
  await submitForm();
  expect(mockDialog).toBeUndefined();
  expect(
    screen.getByText(ETranslations.redemption_prize_email_invalid__msg),
  ).toBeTruthy();

  await act(async () => {
    type('email', 'qa@example.com');
  });
  await submitForm();
  expect(mockDialog).toBeDefined();
});

describe('answers longer than the server accepts', () => {
  const MAX = ETranslations.redemption_prize_field_max_length__msg;
  const invalid = (part: string) =>
    inputOf(`address-${part}`).getAttribute('aria-invalid');

  it('names every address part that is too long and submits once shortened', async () => {
    mockSubmit.mockResolvedValue({ success: true, data: {} });
    open([ADDRESS]);
    type('address-city', 'Testville');
    type('address-line1', 'a'.repeat(201));
    type('address-postalCode', '1'.repeat(65));
    await submitForm();
    expect(mockDialog).toBeUndefined();
    expect(document.body.textContent).toContain(
      `${ETranslations.redemption_prize_address_street__title}: ${MAX} 200\n` +
        `${ETranslations.redemption_prize_address_postal_code__title}: ${MAX} 64`,
    );
    expect(invalid('line1')).toBe('true');
    expect(invalid('postalCode')).toBe('true');
    expect(invalid('city')).toBe('false');
    // Nothing is cut or cleared.
    expect(inputOf('address-line1')).toHaveProperty('value', 'a'.repeat(201));
    expect(inputOf('address-city')).toHaveProperty('value', 'Testville');

    await act(async () => {
      type('address-line1', 'a'.repeat(200));
      type('address-postalCode', '1'.repeat(64));
    });
    await submitForm();
    await confirm();
    expect(mockSubmit).toHaveBeenCalledTimes(1);
    expect(mockSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'CODE',
        answers: {
          address: expect.objectContaining({
            city: 'Testville',
            line1: 'a'.repeat(200),
            postalCode: '1'.repeat(64),
          }) as unknown,
        },
      }),
    );
  });

  it.each([
    ['text', undefined, 200],
    ['textarea', undefined, 2000],
    // The configured limit wins over the default, in both directions.
    ['text', 500, 500],
    ['textarea', 100, 100],
  ] as const)('limits a %s set to %s to %d', async (kind, maxLength, max) => {
    open([{ ...field('note', kind), maxLength }], 'infoOnly');
    type('note', 'a'.repeat(max + 1));
    await submitForm();
    expect(mockDialog).toBeUndefined();
    expect(screen.getByText(`${MAX} ${max}`)).toBeTruthy();

    await act(async () => {
      type('note', ` ${'a'.repeat(max)} `);
    });
    await submitForm();
    expect(mockDialog).toBeDefined();
  });
});

describe('form changed on the server', () => {
  const CHANGED = {
    success: false,
    error: { code: 100_707, message: 'The form changed.' },
  };

  it('keeps the reason when loading the new form fails', async () => {
    mockSubmit.mockResolvedValue(CHANGED);
    mockResolve.mockResolvedValue(TIMEOUT);
    open([NAME]);
    type('recipientName', 'Ann');
    await submitForm();
    await confirm();
    expect(mockToast.mock.calls).toEqual([[{ title: 'The form changed.' }]]);
    // The answers stay, and submitting again retries the load.
    expect(inputOf('recipientName')).toHaveProperty('value', 'Ann');
    mockResolve.mockResolvedValue({
      success: true,
      data: {
        prizeCampaign: { ...mockConfig, configVersion: 2, fields: [EMAIL] },
      },
    });
    await submitForm();
    await confirm();
    expect(mockSubmit).toHaveBeenCalledTimes(2);
    expect(inputOf('email')).toBeTruthy();
    expect(mockToast).toHaveBeenCalledTimes(2);
  });

  it('opens the stored claim without an error', async () => {
    mockSubmit.mockResolvedValue(CHANGED);
    mockResolve.mockResolvedValue({
      success: true,
      data: { prizeCampaign: { ...mockConfig, myClaim: { claimId: 'x' } } },
    });
    open([]);
    await submitForm();
    await confirm();
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockToast).not.toHaveBeenCalled();
  });
});

it.each([
  ['the form changed', 100_707],
  ['the code is used', 100_703],
])('keeps the reason when %s and the reload rejects', async (_name, code) => {
  mockSubmit.mockResolvedValue({
    success: false,
    error: { code, message: 'Server reason.' },
  });
  mockResolve.mockRejectedValue(new Error('call timeout'));
  open([]);
  await submitForm();
  await confirm();
  expect(mockToast.mock.calls).toEqual([[{ title: 'Server reason.' }]]);
});

describe('retrying while the failure message is still visible', () => {
  const GENERIC = ETranslations.redemption_prize_submit_failed__msg;

  async function failOnce(otherTitle = 'other') {
    mockSubmit.mockResolvedValueOnce(TIMEOUT);
    open([]);
    await submitForm();
    await confirm();
    expect(visibleTitles()).toEqual([GENERIC]);
    // Something else reports an error meanwhile.
    Toast.error({ title: otherTitle });
    await submitForm();
  }

  it('removes it, and only it, when the retry succeeds', async () => {
    await failOnce();
    mockSubmit.mockResolvedValueOnce({ success: true, data: {} });
    await confirm();
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(visibleTitles()).toEqual(['other']);
  });

  it('keeps the same message reported by something else', async () => {
    await failOnce(GENERIC);
    mockSubmit.mockResolvedValueOnce({ success: true, data: {} });
    await confirm();
    expect(visibleTitles()).toEqual([GENERIC]);
  });

  it('removes it when the retry finds the stored claim', async () => {
    await failOnce();
    mockSubmit.mockResolvedValueOnce({
      success: false,
      error: { code: 100_703, message: 'Used.' },
    });
    mockResolve.mockResolvedValue({
      success: true,
      data: { prizeCampaign: { ...mockConfig, myClaim: { claimId: 'x' } } },
    });
    await confirm();
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(visibleTitles()).toEqual(['other']);
  });

  it.each([
    ['another reason', { code: 100_705, message: 'Ended.' }, 'Ended.'],
    ['the same reason', TIMEOUT.error, GENERIC],
  ])(
    'shows only the latest failure when the retry fails for %s',
    async (_name, error, latest) => {
      await failOnce();
      mockSubmit.mockResolvedValueOnce({ success: false, error });
      await confirm();
      expect(visibleTitles()).toEqual(['other', latest]);
    },
  );
});

it('shows the generic message when the submit itself times out', async () => {
  mockSubmit.mockResolvedValue(TIMEOUT);
  open([]);
  await submitForm();
  await confirm();
  expect(mockToast).toHaveBeenCalledWith({
    title: ETranslations.redemption_prize_submit_failed__msg,
  });
  expect(mockResolve).not.toHaveBeenCalled();
});
