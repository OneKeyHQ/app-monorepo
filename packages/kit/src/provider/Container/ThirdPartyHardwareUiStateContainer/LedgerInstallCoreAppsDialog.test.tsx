/** @jest-environment jsdom */
import type { ReactElement, ReactNode } from 'react';

import { render } from '@testing-library/react';

import { ensureLedgerCoreAppsReady } from './LedgerInstallCoreAppsDialog';

const mockDialogShow = jest.fn(
  (_props: { renderContent: ReactElement; onClose?: () => void }) => ({
    close: jest.fn(),
  }),
);
const mockDialogHeader = jest.fn((_props: Record<string, unknown>) => null);

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/components', () => ({
  Button: () => null,
  Checkbox: () => null,
  Dialog: {
    show: (props: { renderContent: ReactElement; onClose?: () => void }) =>
      mockDialogShow(props),
    Header: (props: Record<string, unknown>) => mockDialogHeader(props),
  },
  Toast: { error: jest.fn() },
  YStack: ({ children }: { children?: ReactNode }) => children,
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  thirdPartyAppInstallAtom: { set: jest.fn() },
  thirdPartyBatchInstallAtom: { set: jest.fn() },
  useThirdPartyAppInstallAtom: () => [undefined],
}));

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { onLocaleChange: jest.fn() },
}));

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHardware: {
      // No Ledger app installed: the install dialog opens.
      thirdPartyHardwareListInstalledAppNames: jest.fn(async () => ({
        success: true,
        payload: [],
      })),
    },
  },
}));

jest.mock('../DeviceStageContainer/waitForDeviceStageExit', () => ({
  yieldDeviceStageToDialog: jest.fn(async () => undefined),
}));

jest.mock('./installLedgerCoreApps', () => ({
  installLedgerCoreApps: jest.fn(),
}));

// Opens the install dialog and returns the header its content sets.
async function openDialogHeader(
  params: Parameters<typeof ensureLedgerCoreAppsReady>[0],
) {
  const pending = ensureLedgerCoreAppsReady(params);
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
  expect(mockDialogShow).toHaveBeenCalledTimes(1);
  const dialogProps = mockDialogShow.mock.calls[0][0];
  render(dialogProps.renderContent);
  const header = mockDialogHeader.mock.calls.at(-1)?.[0];
  // Closing without installing settles the check.
  dialogProps.onClose?.();
  await expect(pending).resolves.toEqual({
    ok: false,
    reason: 'installNotCompleted',
  });
  return header;
}

describe('ensureLedgerCoreAppsReady install dialog header', () => {
  beforeEach(() => {
    mockDialogShow.mockClear();
    mockDialogHeader.mockClear();
  });

  it('keeps the setup copy in the dialog header by default', async () => {
    await expect(
      openDialogHeader({ connectId: 'ledger-1', requiredApps: ['Ethereum'] }),
    ).resolves.toEqual({
      title: 'global.get_started',
      description: 'hardware_third_party_app_install_required_desc',
    });
  });

  it("uses the caller's title and description for a single task", async () => {
    await expect(
      openDialogHeader({
        connectId: 'ledger-1',
        requiredApps: ['Ethereum'],
        title: 'Install Ethereum App',
        description: 'Binding needs an EVM address.',
      }),
    ).resolves.toEqual({
      title: 'Install Ethereum App',
      description: 'Binding needs an EVM address.',
    });
    // Also handed to the dialog itself, so the first frame already has it.
    expect(mockDialogShow).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Install Ethereum App',
        description: 'Binding needs an EVM address.',
      }),
    );
  });

  // The flow that asked is gone by the time the device answers: no prompt.
  it('opens no install prompt once the caller is no longer active', async () => {
    await expect(
      ensureLedgerCoreAppsReady({
        connectId: 'ledger-1',
        requiredApps: ['Ethereum'],
        isActive: () => false,
      }),
    ).resolves.toEqual({ ok: false, reason: 'installNotCompleted' });
    expect(mockDialogShow).not.toHaveBeenCalled();
  });

  // Gone while the device stage was making room for the dialog.
  it('opens no install prompt when the caller leaves during the hand-off', async () => {
    const isActive = jest
      .fn<boolean, []>()
      .mockReturnValueOnce(true)
      .mockReturnValue(false);
    await expect(
      ensureLedgerCoreAppsReady({
        connectId: 'ledger-1',
        requiredApps: ['Ethereum'],
        isActive,
      }),
    ).resolves.toEqual({ ok: false, reason: 'installNotCompleted' });
    expect(isActive).toHaveBeenCalledTimes(2);
    expect(mockDialogShow).not.toHaveBeenCalled();
  });
});
