/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import NostrSignEventModal from './NostrSignEventModal';

type IClose = (extra?: { flag?: string }) => void;

const mockResolve = jest.fn();
const mockReject = jest.fn();
const mockClosePage = jest.fn();
const mockGetCachedPassword = jest.fn();
const mockPromptPassword = jest.fn();
const mockWhenAppUnlocked = jest.fn();
const mockNostr = {
  signEvent: jest.fn(async (_params: unknown) => ({ data: 'signed event' })),
  signSchnorr: jest.fn(async (_params: unknown) => ({ data: 'signed hash' })),
  encrypt: jest.fn(async (_params: unknown) => ({ data: 'encrypted' })),
  decrypt: jest.fn(async (_params: unknown) => ({ data: 'plain text' })),
};
let mockQuery: Record<string, unknown> = {};

// What the check of the site has found so far.
const checkedSite = { continueOperate: true, showContinueOperate: false };
const uncheckedSite = { continueOperate: false, showContinueOperate: false };
const siteWithWarning = { continueOperate: false, showContinueOperate: true };
const acceptedWarning = { continueOperate: true, showContinueOperate: true };
let mockSite = checkedSite;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const Children = ({ children }: { children?: ReactNode }) => <>{children}</>;
  return {
    Page: { Header: () => null, Body: Children, Footer: Children },
    YStack: Children,
    SizableText: Children,
    Button: Children,
    TextArea: ({ value }: { value: string }) => <p>{value}</p>,
    Spinner: () => <i data-testid="spinner" />,
    Checkbox: ({
      testID,
      label,
      value,
      onChange,
    }: {
      testID: string;
      label: string;
      value: boolean;
      onChange: (value: boolean) => void;
    }) => (
      <input
        type="checkbox"
        aria-label={label}
        data-testid={testID}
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
      getCachedPassword: async () => mockGetCachedPassword() as unknown,
      promptPasswordVerifyByAccount: async (params: unknown) =>
        mockPromptPassword(params) as unknown,
    },
    serviceNostr: {
      signEvent: (params: unknown) => mockNostr.signEvent(params),
      signSchnorr: (params: unknown) => mockNostr.signSchnorr(params),
      encrypt: (params: unknown) => mockNostr.encrypt(params),
      decrypt: (params: unknown) => mockNostr.decrypt(params),
      getEncryptedData: async () => null,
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
  useRiskDetection: () => mockSite,
}));

jest.mock('../components/DAppAccountList', () => ({
  DAppAccountListStandAloneItem: () => <p>account of the connection</p>,
  DAppAccountListStandAloneItemReadonly: ({
    accountId,
    networkId,
  }: {
    accountId: string;
    networkId: string;
  }) => <p>{`${networkId} ${accountId}`}</p>,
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
    confirmButtonProps,
  }: {
    onConfirm: (close: IClose) => void;
    onCancel: () => void;
    confirmButtonProps: { disabled: boolean };
  }) => (
    <>
      <button
        type="button"
        disabled={confirmButtonProps.disabled}
        onClick={() => onConfirm(mockClosePage)}
      >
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

const account = {
  walletId: 'hd-1',
  accountId: "hd-1--m/44'/1237'/0'/0/0",
  networkId: 'nostr--0',
};
const message = { pubkey: '02'.repeat(32), ciphertext: 'secret' };

async function open(params: Record<string, unknown>) {
  mockQuery = {
    $sourceInfo: { id: 1, origin: 'https://chat.example' },
    ...account,
    ...params,
  };
  const page = render(<NostrSignEventModal />);
  await act(async () => jest.advanceTimersByTimeAsync(300));
  return page;
}

async function press(name: 'yes' | 'no') {
  fireEvent.click(screen.getByText(name));
  await act(async () => jest.advanceTimersByTimeAsync(300));
}

const box = () => screen.queryByRole<HTMLInputElement>('checkbox');

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  mockGetCachedPassword.mockReturnValue('cached');
  mockPromptPassword.mockResolvedValue({ password: 'entered' });
  mockWhenAppUnlocked.mockResolvedValue(undefined);
  mockSite = checkedSite;
});

afterEach(() => jest.useRealTimers());

describe('question before messages are decrypted', () => {
  test('offers not to ask again, with the box ticked', async () => {
    await open(message);

    expect(screen.getByText('dapp_connect.decrypted_request')).toBeTruthy();
    expect(screen.getByText('secret')).toBeTruthy();
    expect(box()?.checked).toBe(true);
    expect(box()?.getAttribute('aria-label')).toBe(
      'dapp_connect.do_not_ask_again',
    );

    await press('yes');

    expect(mockResolve.mock.calls).toEqual([[{ dontAskAgain: true }]]);
    expect(mockClosePage).toHaveBeenCalledWith({ flag: 'Confirmed' });
  });

  test('names the account of the request', async () => {
    await open(message);
    expect(
      screen.getByText(`${account.networkId} ${account.accountId}`),
    ).toBeTruthy();
    expect(screen.queryByText('account of the connection')).toBeNull();
  });

  test('passes on an unticked box', async () => {
    await open(message);
    fireEvent.click(box() as HTMLInputElement);
    expect(box()?.checked).toBe(false);

    await press('yes');

    expect(mockResolve.mock.calls).toEqual([[{ dontAskAgain: false }]]);
  });

  test('leaves the decrypting to the request', async () => {
    await open(message);
    await press('yes');
    expect(mockNostr.decrypt).not.toHaveBeenCalled();
  });

  test('is answered with no by the other button', async () => {
    await open(message);
    await press('no');
    expect(mockReject).toHaveBeenCalledTimes(1);
    expect(mockResolve).not.toHaveBeenCalled();
  });

  test('asks for the passcode after a yes when none is kept', async () => {
    mockGetCachedPassword.mockReturnValue(undefined);
    await open(message);
    expect(mockPromptPassword).not.toHaveBeenCalled();

    await press('yes');

    expect(mockPromptPassword).toHaveBeenCalledWith({
      accountId: account.accountId,
    });
    expect(mockResolve.mock.calls).toEqual([[{ dontAskAgain: true }]]);
  });

  test('is closed and answered with no when the passcode is not entered', async () => {
    mockGetCachedPassword.mockReturnValue(undefined);
    mockPromptPassword.mockRejectedValue(new Error('cancelled'));
    await open(message);

    await press('yes');

    expect(mockResolve).not.toHaveBeenCalled();
    expect(mockReject).toHaveBeenCalledTimes(1);
    expect(mockClosePage).toHaveBeenCalledTimes(1);
  });

  test('needs no passcode for a hardware wallet', async () => {
    mockGetCachedPassword.mockReturnValue(undefined);
    await open({ ...message, walletId: 'hw-1' });

    await press('yes');

    expect(mockPromptPassword).not.toHaveBeenCalled();
    expect(mockResolve.mock.calls).toEqual([[{ dontAskAgain: true }]]);
  });
});

describe('unlock without a question', () => {
  test('goes on by itself when the app is unlocked', async () => {
    let unlock: () => void = () => undefined;
    mockWhenAppUnlocked.mockReturnValue(
      new Promise<void>((resolve) => {
        unlock = resolve;
      }),
    );
    await open({ ...message, unlockOnly: true });

    expect(screen.getByTestId('spinner')).toBeTruthy();
    expect(screen.queryByText('yes')).toBeNull();
    expect(screen.queryByText('secret')).toBeNull();
    expect(mockResolve).not.toHaveBeenCalled();

    unlock();
    await act(async () => jest.advanceTimersByTimeAsync(300));

    expect(mockPromptPassword).not.toHaveBeenCalled();
    expect(mockResolve).toHaveBeenCalledTimes(1);
    expect(mockClosePage).toHaveBeenCalledWith({ flag: 'Confirmed' });
  });

  test('asks for the passcode when none is kept', async () => {
    mockGetCachedPassword.mockReturnValue(undefined);
    await open({ ...message, unlockOnly: true });

    expect(mockPromptPassword).toHaveBeenCalledTimes(1);
    expect(mockResolve).toHaveBeenCalledTimes(1);
  });

  test('is closed when the passcode is not entered', async () => {
    mockGetCachedPassword.mockReturnValue(undefined);
    mockPromptPassword.mockRejectedValue(new Error('cancelled'));
    await open({ ...message, unlockOnly: true });

    expect(mockReject).toHaveBeenCalledTimes(1);
    expect(mockClosePage).toHaveBeenCalledTimes(1);
  });

  test('waits until the site is checked', async () => {
    mockSite = uncheckedSite;
    const page = await open({ ...message, unlockOnly: true });

    expect(screen.getByTestId('spinner')).toBeTruthy();
    expect(mockResolve).not.toHaveBeenCalled();

    mockSite = checkedSite;
    page.rerender(<NostrSignEventModal />);
    await act(async () => jest.advanceTimersByTimeAsync(300));

    expect(mockResolve).toHaveBeenCalledTimes(1);
  });

  test('shows the page when there is a warning about the site', async () => {
    mockSite = siteWithWarning;
    const page = await open({ ...message, unlockOnly: true });

    expect(screen.queryByTestId('spinner')).toBeNull();
    expect(screen.getByText('dapp_connect.decrypted_request')).toBeTruthy();
    expect(screen.getByText('secret')).toBeTruthy();
    expect(box()).toBeNull();
    await press('yes');
    expect(mockResolve).not.toHaveBeenCalled();

    mockSite = acceptedWarning;
    page.rerender(<NostrSignEventModal />);
    await act(async () => jest.advanceTimersByTimeAsync(300));
    expect(mockResolve).not.toHaveBeenCalled();

    await press('yes');
    expect(mockResolve).toHaveBeenCalledTimes(1);
    expect(mockClosePage).toHaveBeenCalledWith({ flag: 'Confirmed' });
  });

  test('stops with the page', async () => {
    let unlock: () => void = () => undefined;
    mockWhenAppUnlocked.mockReturnValue(
      new Promise<void>((resolve) => {
        unlock = resolve;
      }),
    );
    const page = await open({ ...message, unlockOnly: true });
    page.unmount();
    unlock();
    await jest.advanceTimersByTimeAsync(300);

    expect(mockResolve).not.toHaveBeenCalled();
  });
});

describe('the other requests of the page', () => {
  test('signing an event offers not to ask again, with the box not ticked', async () => {
    const event = { kind: 1, content: 'hi' };
    await open({ event });
    expect(box()?.checked).toBe(false);

    await press('yes');

    expect(mockNostr.signEvent).toHaveBeenCalledWith({
      event,
      ...account,
      options: { origin: 'https://chat.example', autoSign: false },
    });
    expect(mockResolve.mock.calls).toEqual([['signed event']]);
  });

  test('signing an event passes on a ticked box', async () => {
    await open({ event: { kind: 1, content: 'hi' } });
    fireEvent.click(box() as HTMLInputElement);
    await press('yes');
    expect(mockNostr.signEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        options: { origin: 'https://chat.example', autoSign: true },
      }),
    );
  });

  test('encrypting and signing a hash have no box', async () => {
    const page = await open({ pubkey: message.pubkey, plaintext: 'hi' });
    expect(box()).toBeNull();
    await press('yes');
    expect(mockResolve).toHaveBeenLastCalledWith('encrypted');
    page.unmount();

    await open({ sigHash: 'ab'.repeat(32) });
    expect(box()).toBeNull();
    await press('yes');
    expect(mockResolve).toHaveBeenLastCalledWith('signed hash');
  });

  test('name the account of the connection', async () => {
    for (const request of [
      { event: { kind: 1, content: 'hi' } },
      { pubkey: message.pubkey, plaintext: 'hi' },
      { sigHash: 'ab'.repeat(32) },
    ]) {
      const page = await open(request);
      expect(screen.getByText('account of the connection')).toBeTruthy();
      page.unmount();
    }
  });

  test('stay open when the passcode is not entered', async () => {
    mockGetCachedPassword.mockReturnValue(undefined);
    mockPromptPassword.mockRejectedValue(new Error('cancelled'));
    await open({ sigHash: 'ab'.repeat(32) });
    await press('yes');
    expect(mockReject).toHaveBeenCalledTimes(1);
    expect(mockClosePage).not.toHaveBeenCalled();
  });
});
