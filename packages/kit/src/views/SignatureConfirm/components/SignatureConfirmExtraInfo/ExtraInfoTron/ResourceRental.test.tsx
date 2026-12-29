/** @jest-environment jsdom */
/*
yarn jest packages/kit/src/views/SignatureConfirm/components/SignatureConfirmExtraInfo/ExtraInfoTron/ResourceRental.test.tsx

The rental switch is drawn on the confirm page and on the bulk revoke page.
Both ask the same way before it is switched off for the first time.
*/
import { renderHook } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { useResourceRentalToggle } from './ResourceRental';

type IDialogProps = {
  title: string;
  description: string;
  showCancelButton: boolean;
  onCancelText: string;
  onConfirmText: string;
  onCancel: (close: () => Promise<void>) => void;
  onConfirm: (dialog: { close: () => Promise<void> }) => void;
};
const mockDialogShow = jest.fn<void, [IDialogProps]>();
const mockSetTronRentalSettings = jest.fn<void, [unknown]>();
let mockPreventDisableTronRental = false;

jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
jest.mock('@onekeyhq/components', () => ({
  Dialog: { show: (props: IDialogProps) => mockDialogShow(props) },
}));
jest.mock('@onekeyhq/kit/src/hooks/useHelpLink', () => ({
  useHelpLink: () => 'https://help.example/rental',
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm', () => ({
  useSignatureConfirmActions: jest.fn(),
  useTronResourceRentalInfoAtom: jest.fn(),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  settingsTronRentalPersistAtom: {
    set: (value: unknown) => mockSetTronRentalSettings(value),
  },
  useSettingsTronRentalPersistAtom: () => [
    { preventDisableTronRental: mockPreventDisableTronRental },
  ],
}));
jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { formatMessage: ({ id }: { id: string }) => id } },
}));
jest.mock('@onekeyhq/shared/src/style', () => ({ listItemPressStyle: {} }));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
  openUrlInApp: jest.fn(),
}));
jest.mock('../../SignatureConfirmItem', () => ({ SignatureConfirmItem: {} }));
jest.mock('../../SignatureConfirmPage/SignatureConfirmRow', () => ({
  SignatureConfirmRow: () => null,
}));

const setEnabled = jest.fn();
const toggle = (isEnabled: boolean) =>
  renderHook(() => useResourceRentalToggle(setEnabled)).result.current(
    isEnabled,
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockPreventDisableTronRental = false;
});

describe('useResourceRentalToggle', () => {
  it('asks before the rental is switched off for the first time', () => {
    toggle(false);

    expect(setEnabled).not.toHaveBeenCalled();
    expect(mockDialogShow).toHaveBeenCalledTimes(1);
    expect(mockDialogShow.mock.calls[0][0]).toMatchObject({
      title: ETranslations.wallet_disable_energy_rental_title,
      description: ETranslations.wallet_disable_energy_rental_description,
      showCancelButton: true,
      onCancelText: ETranslations.global_disable_button,
      onConfirmText: ETranslations.global_cancel,
    });
    // Asked once: the next switch-off goes through.
    expect(mockSetTronRentalSettings).toHaveBeenCalledWith({
      preventDisableTronRental: true,
    });
  });

  it('switches it off when the dialog is answered with its disable button', () => {
    toggle(false);
    const close = jest.fn(async () => {});
    mockDialogShow.mock.calls[0][0].onCancel(close);

    expect(setEnabled).toHaveBeenCalledTimes(1);
    expect(setEnabled).toHaveBeenCalledWith(false);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('leaves it on when the dialog is cancelled', () => {
    toggle(false);
    const close = jest.fn(async () => {});
    mockDialogShow.mock.calls[0][0].onConfirm({ close });

    expect(setEnabled).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('switches it off right away once the dialog has been seen', () => {
    mockPreventDisableTronRental = true;
    toggle(false);

    expect(mockDialogShow).not.toHaveBeenCalled();
    expect(mockSetTronRentalSettings).not.toHaveBeenCalled();
    expect(setEnabled).toHaveBeenCalledWith(false);
  });

  it('switches it on without asking', () => {
    toggle(true);

    expect(mockDialogShow).not.toHaveBeenCalled();
    expect(mockSetTronRentalSettings).not.toHaveBeenCalled();
    expect(setEnabled).toHaveBeenCalledWith(true);
  });
});
