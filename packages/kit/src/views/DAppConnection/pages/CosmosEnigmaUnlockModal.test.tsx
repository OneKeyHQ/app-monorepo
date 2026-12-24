/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import CosmosEnigmaUnlockModal from './CosmosEnigmaUnlockModal';

const mockResolve = jest.fn();
const mockReject = jest.fn();
const mockClosePage = jest.fn();
const mockPromptPassword = jest.fn();
const mockWhenAppUnlocked = jest.fn();
let mockQuery: Record<string, unknown> = {};

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: { chain: string }) =>
      values ? `${id} ${values.chain}` : id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const Children = ({ children }: { children?: ReactNode }) => <>{children}</>;
  return {
    Page: { Header: () => null, Body: Children, Footer: Children },
    YStack: Children,
    Spinner: () => <i data-testid="spinner" />,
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
    usePageNavigation: () => ({
      pop: (extra?: { flag?: string }) => {
        mockClosePage(extra);
      },
    }),
  };
});

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    servicePassword: {
      promptPasswordVerify: async () => mockPromptPassword() as unknown,
    },
  },
}));

jest.mock('../../../hooks/useDappApproveAction', () => ({
  __esModule: true,
  default: () => ({
    resolve: ({ result, close }: { result: unknown; close: () => void }) => {
      mockResolve(result);
      close();
    },
    reject: ({ close }: { close?: () => void } = {}) => {
      mockReject();
      close?.();
    },
  }),
}));

jest.mock('../../../hooks/useDappQuery', () => ({
  __esModule: true,
  default: () => mockQuery,
}));

jest.mock('../../../utils/passwordUtils', () => ({
  whenAppUnlocked: (signal: AbortSignal) =>
    mockWhenAppUnlocked(signal) as unknown,
}));

jest.mock('../hooks/useRiskDetection', () => ({
  useRiskDetection: () => ({ continueOperate: true }),
}));

jest.mock('../components/DAppAccountList', () => ({
  DAppAccountListStandAloneItem: () => null,
}));

jest.mock('../components/DAppRequestLayout', () => ({
  DAppRequestLayout: ({
    title,
    subtitle,
    children,
  }: {
    title: string;
    subtitle: string;
    children: ReactNode;
  }) => (
    <>
      <h1>{title}</h1>
      <h2>{subtitle}</h2>
      {children}
    </>
  ),
  DAppRequestFooter: ({
    onConfirm,
    onCancel,
  }: {
    onConfirm: (close: (extra?: { flag?: string }) => void) => void;
    onCancel: () => void;
  }) => (
    <>
      <button type="button" onClick={() => onConfirm(mockClosePage)}>
        yes
      </button>
      <button type="button" onClick={onCancel}>
        no
      </button>
    </>
  ),
}));

jest.mock('./DappOpenModalPage', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => children,
}));

async function open(params: Record<string, unknown> = {}) {
  mockQuery = {
    $sourceInfo: { id: 1, origin: 'https://swap.example' },
    walletId: 'hd-1',
    accountId: "hd-1--m/44'/118'/0'/0/0",
    networkId: 'cosmos--secret-4',
    ...params,
  };
  await act(async () => {
    render(<CosmosEnigmaUnlockModal />);
  });
}

async function press(name: 'yes' | 'no') {
  await act(async () => {
    fireEvent.click(screen.getByText(name));
  });
}

const box = () => screen.getByRole<HTMLInputElement>('checkbox');

beforeEach(() => {
  jest.clearAllMocks();
  mockPromptPassword.mockResolvedValue({ password: 'entered' });
  mockWhenAppUnlocked.mockResolvedValue(undefined);
});

test('the question offers not to ask again, with the box ticked', async () => {
  await open();

  expect(screen.getByText('dapp_connect.decrypted_request')).toBeTruthy();
  expect(
    screen.getByText(
      'dapp_connect.allow_to_access_your_chain_decrypted_message Secret Network',
    ),
  ).toBeTruthy();
  expect(box().checked).toBe(true);
  expect(box().getAttribute('aria-label')).toBe(
    'dapp_connect.do_not_ask_again',
  );
  expect(mockPromptPassword).not.toHaveBeenCalled();

  await press('yes');

  expect(mockPromptPassword).toHaveBeenCalledTimes(1);
  expect(mockResolve.mock.calls).toEqual([[{ dontAskAgain: true }]]);
  expect(mockClosePage).toHaveBeenCalledWith({ flag: 'Confirmed' });
});

test('the question passes on an unticked box', async () => {
  await open();
  fireEvent.click(box());
  expect(box().checked).toBe(false);

  await press('yes');

  expect(mockResolve.mock.calls).toEqual([[{ dontAskAgain: false }]]);
});

test('the question is answered with no by the other button', async () => {
  await open();
  await press('no');
  expect(mockReject).toHaveBeenCalledTimes(1);
  expect(mockResolve).not.toHaveBeenCalled();
});

test('the question is closed and answered with no when the passcode is not entered', async () => {
  mockPromptPassword.mockRejectedValue(new Error('cancelled'));
  await open();

  await press('yes');

  expect(mockResolve).not.toHaveBeenCalled();
  expect(mockReject).toHaveBeenCalledTimes(1);
  expect(mockClosePage).toHaveBeenCalledTimes(1);
});

test('the unlock without a question goes on by itself', async () => {
  let unlock: () => void = () => undefined;
  mockWhenAppUnlocked.mockReturnValue(
    new Promise<void>((resolve) => {
      unlock = resolve;
    }),
  );
  await open({ unlockOnly: true });

  expect(screen.getByTestId('spinner')).toBeTruthy();
  expect(screen.queryByText('yes')).toBeNull();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(mockResolve).not.toHaveBeenCalled();

  await act(async () => {
    unlock();
  });

  expect(mockResolve).toHaveBeenCalledTimes(1);
  expect(mockClosePage).toHaveBeenCalledWith({ flag: 'Confirmed' });
});
