/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { EDeviceType, HardwareErrorCode } from '@onekeyfe/hd-shared';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';

import { Dialog } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { ICheckAllFirmwareReleaseResult } from '@onekeyhq/shared/types/device';

import { usePrepareUSBConnectForFirmwareUpdate } from '../../Onboardingv2/hooks/usePrepareUSBConnectForFirmwareUpdate';
import { FirmwareUpdateTestIDs } from '../testIDs';

import { FirmwareChangeLogView } from './FirmwareChangeLogView';

let mockIsNative = true;
let mockIsDesktop = false;
const mockSetStepInfo = jest.fn();
const mockShowCheckList = jest.fn();
const mockDetectUSBDeviceAvailability = jest.fn<Promise<boolean>, [unknown]>();

jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isNative() {
      return mockIsNative;
    },
    get isDesktop() {
      return mockIsDesktop;
    },
  },
}));

// The jest moduleNameMapper sends every `@onekeyhq/components` path, deep
// ones included, to this one module.
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Div = ({ children }: { children?: ReactNode }) =>
    React.createElement('div', undefined, children);
  return {
    Accordion: Div,
    Notice: () => null,
    Dialog: { show: jest.fn() },
    Icon: () => null,
    Markdown: Div,
    SizableText: Div,
    Stack: Div,
    XStack: Div,
    resetModalRouteByName: jest.fn(),
    resetToRoute: jest.fn(),
    rootNavigationRef: { current: null },
  };
});

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));

jest.mock('use-debounce', () => ({
  useThrottledCallback: (callback: unknown) => callback,
}));

jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ push: jest.fn(), pushModal: jest.fn() }),
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHardware: {
      detectUSBDeviceAvailability: (params: unknown) =>
        mockDetectUSBDeviceAvailability(params),
      checkDeviceReachableForFirmwareUpdate: ({
        connectId,
      }: {
        connectId: string;
      }) => Promise.resolve({ connectId }),
    },
  },
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EFirmwareUpdateSteps: { showCheckList: 'showCheckList' },
  useDevSettingsPersistAtom: () => [{ enabled: false }],
  useFirmwareUpdateDevSettingsPersistAtom: () => [{}],
  useFirmwareUpdateStepInfoAtom: () => [
    { step: 'showChangeLog' },
    mockSetStepInfo,
  ],
  useSettingsPersistAtom: () => [{ locale: 'en-US' }],
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    update: { firmware: { firmwareSwitchStart: jest.fn() } },
  },
}));

// The real hook owns the suggestion dialog; only the checklist is stubbed.
jest.mock('../hooks/useFirmwareUpdateActions', () => {
  const actual = jest.requireActual<
    typeof import('../hooks/useFirmwareUpdateActions')
  >('../hooks/useFirmwareUpdateActions');
  return {
    useFirmwareUpdateActions: () => ({
      ...actual.useFirmwareUpdateActions(),
      showCheckList: mockShowCheckList,
    }),
  };
});

jest.mock('../hooks/bootloaderModeDialogManager', () => ({
  bootloaderModeDialogManager: { show: jest.fn() },
}));

jest.mock('./FirmwareUpdateCheckList', () => ({
  FirmwareUpdateCheckList: () => null,
}));

jest.mock('../hooks/useFirmwareVersionValid', () => ({
  useFirmwareVersionValid: () => ({
    versionValid: (value: string) => !!value,
    unknownMessage: 'Unknown',
  }),
}));

jest.mock('../utils', () => ({
  getFirmwareUpdateUSBPreflightParams:
    jest.requireActual<typeof import('../utils')>('../utils')
      .getFirmwareUpdateUSBPreflightParams,
  getProtocolV2FirmwareVersionDisplayItems: () => [],
  getProtocolV2FirmwareVersionTitle: () => '',
  shouldHidePro2FirmwareDebugInfo: () => false,
}));

jest.mock('./FirmwareUpdateIntroduction', () => ({
  FirmwareUpdateIntroduction: () => null,
}));

jest.mock('./FirmwareVersionProgressBar', () => ({
  FirmwareVersionProgressText: () => null,
}));

jest.mock('./FirmwareUpdatePageLayout', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    // Like Page.Footer, the button fires the handler without awaiting it.
    FirmwareUpdatePageFooter: ({
      onConfirm,
      onConfirmText,
      confirmButtonProps,
    }: {
      onConfirm?: () => void;
      onConfirmText?: string;
      confirmButtonProps?: { testID?: string };
    }) =>
      React.createElement(
        'button',
        {
          type: 'button',
          'data-testid': confirmButtonProps?.testID,
          onClick: () => onConfirm?.(),
        },
        onConfirmText,
      ),
  };
});

jest.mock('../../Onboardingv2/utils', () => ({
  getDesktopForceUSBTransportType: async () => undefined,
}));

type IDialogShowProps = Parameters<typeof Dialog.show>[0];

const mockDialogShow = Dialog.show as jest.MockedFunction<typeof Dialog.show>;

// The 1.0.3 resource refresh of the Pro 2 family; a routine update is a few MB.
const LARGE_UPDATE_BYTES = 22_000_000;
const ROUTINE_UPDATE_BYTES = 2_500_000;

// Pass `bytes` explicitly to size the update; `undefined` means the release
// check could not size it, which is different from the large default.
function buildResult(
  deviceType: EDeviceType,
  ...sizing: [bytes?: number | undefined]
) {
  const estimatedTransferBytes = sizing.length ? sizing[0] : LARGE_UPDATE_BYTES;
  return {
    deviceType,
    estimatedTransferBytes,
  } as ICheckAllFirmwareReleaseResult;
}

function tapUpdateNow() {
  fireEvent.click(screen.getByTestId(FirmwareUpdateTestIDs.updateNowBtn));
}

function lastDialogProps(): IDialogShowProps {
  const { calls } = mockDialogShow.mock;
  return calls[calls.length - 1][0];
}

// A macrotask boundary, so every pending continuation of the click handler
// has run before a "did not advance" assertion is made.
async function settleHandlers() {
  await act(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

// The Bluetooth button is the dialog's cancel button: DialogFrame hands the
// handler a close that reports the 'cancel' flag.
async function continueViaBluetooth() {
  const props = lastDialogProps();
  await act(async () => {
    props.onCancel?.(async () => {
      await props.onClose?.({ flag: 'cancel' });
    });
  });
  await settleHandlers();
}

// The close button, backdrop and back key close without going through any
// button handler.
async function dismissSuggestion(extra?: { flag?: string }) {
  await act(async () => {
    await lastDialogProps().onClose?.(extra);
  });
  await settleHandlers();
}

describe('FirmwareChangeLogView desktop USB suggestion', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsNative = true;
    mockIsDesktop = false;
    mockDetectUSBDeviceAvailability.mockResolvedValue(true);
  });

  it.each([EDeviceType.Pro, EDeviceType.Pro2, EDeviceType.Neo])(
    'suggests desktop USB for a large %s update on mobile before the checklist',
    (deviceType) => {
      const onConfirmClick = jest.fn();
      render(
        <FirmwareChangeLogView
          result={buildResult(deviceType)}
          onConfirmClick={onConfirmClick}
        />,
      );

      tapUpdateNow();

      expect(mockDialogShow).toHaveBeenCalledTimes(1);
      expect(lastDialogProps()).toMatchObject({
        icon: 'TypeCoutline',
        title: ETranslations.firmware_update_install_page__title,
        description: ETranslations.firmware_update_usb_recommended__desc,
        onConfirmText:
          ETranslations.firmware_update_download_desktop_app__action,
        confirmButtonProps: {
          icon: 'LaptopOutline',
          testID: FirmwareUpdateTestIDs.usbSuggestionDownloadBtn,
        },
        onCancelText:
          ETranslations.firmware_update_continue_via_bluetooth__action,
        cancelButtonProps: {
          icon: 'BluetoothOutline',
          testID: FirmwareUpdateTestIDs.usbSuggestionContinueBtn,
        },
      });
      expect(mockSetStepInfo).not.toHaveBeenCalled();
      expect(mockShowCheckList).not.toHaveBeenCalled();
      expect(onConfirmClick).not.toHaveBeenCalled();
    },
  );

  it('opens the checklist once the Bluetooth button has closed the suggestion', async () => {
    const result = buildResult(EDeviceType.Pro2);
    const onConfirmClick = jest.fn();
    render(
      <FirmwareChangeLogView result={result} onConfirmClick={onConfirmClick} />,
    );

    tapUpdateNow();
    await continueViaBluetooth();

    expect(mockSetStepInfo).toHaveBeenCalledTimes(1);
    expect(mockSetStepInfo).toHaveBeenCalledWith({
      step: 'showCheckList',
      payload: undefined,
    });
    expect(mockShowCheckList).toHaveBeenCalledTimes(1);
    expect(mockShowCheckList).toHaveBeenCalledWith({ result });
    expect(onConfirmClick).toHaveBeenCalledTimes(1);
    expect(mockDialogShow).toHaveBeenCalledTimes(1);
  });

  it('asks once per page: the Bluetooth choice stands after the checklist is closed', async () => {
    const result = buildResult(EDeviceType.Pro2);
    render(<FirmwareChangeLogView result={result} />);

    tapUpdateNow();
    await continueViaBluetooth();
    expect(mockShowCheckList).toHaveBeenCalledTimes(1);

    // The checklist was closed without continuing; "Update now" again.
    tapUpdateNow();
    await settleHandlers();

    expect(mockDialogShow).toHaveBeenCalledTimes(1);
    expect(mockShowCheckList).toHaveBeenCalledTimes(2);
  });

  it.each([
    { label: 'the close button, backdrop or back key', extra: undefined },
    {
      label: 'a confirm flag without the Bluetooth button',
      extra: { flag: 'confirm' },
    },
  ])(
    'stays on the changelog when the suggestion closes via $label',
    async ({ extra }) => {
      const result = buildResult(EDeviceType.Neo);
      const onConfirmClick = jest.fn();
      render(
        <FirmwareChangeLogView
          result={result}
          onConfirmClick={onConfirmClick}
        />,
      );

      tapUpdateNow();
      await dismissSuggestion(extra);

      expect(mockSetStepInfo).not.toHaveBeenCalled();
      expect(mockShowCheckList).not.toHaveBeenCalled();
      expect(onConfirmClick).not.toHaveBeenCalled();

      // The next tap starts over and can still go through.
      tapUpdateNow();
      expect(mockDialogShow).toHaveBeenCalledTimes(2);
      await continueViaBluetooth();

      expect(mockShowCheckList).toHaveBeenCalledTimes(1);
      expect(mockShowCheckList).toHaveBeenCalledWith({ result });
      expect(onConfirmClick).toHaveBeenCalledTimes(1);
    },
  );

  it('does not ask again when the entry already showed the suggestion', () => {
    const result = buildResult(EDeviceType.Pro2);
    const onConfirmClick = jest.fn();
    render(
      <FirmwareChangeLogView
        result={result}
        onConfirmClick={onConfirmClick}
        usbSuggestionAcknowledged
      />,
    );

    tapUpdateNow();

    expect(mockDialogShow).not.toHaveBeenCalled();
    expect(mockShowCheckList).toHaveBeenCalledTimes(1);
    expect(mockShowCheckList).toHaveBeenCalledWith({ result });
    expect(onConfirmClick).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      label: 'a routine Pro 2 update',
      deviceType: EDeviceType.Pro2,
      bytes: ROUTINE_UPDATE_BYTES,
    },
    {
      label: 'a routine Neo update',
      deviceType: EDeviceType.Neo,
      bytes: ROUTINE_UPDATE_BYTES,
    },
    {
      label: 'a Pro 2 update of unknown size',
      deviceType: EDeviceType.Pro2,
      bytes: undefined,
    },
    {
      label: 'a routine Pro update',
      deviceType: EDeviceType.Pro,
      bytes: ROUTINE_UPDATE_BYTES,
    },
    {
      label: 'a Classic 1S update',
      deviceType: EDeviceType.Classic1s,
      bytes: LARGE_UPDATE_BYTES,
    },
    {
      label: 'a Classic Pure update',
      deviceType: EDeviceType.ClassicPure,
      bytes: LARGE_UPDATE_BYTES,
    },
    {
      label: 'a Touch update',
      deviceType: EDeviceType.Touch,
      bytes: LARGE_UPDATE_BYTES,
    },
    {
      label: 'a Mini update',
      deviceType: EDeviceType.Mini,
      bytes: LARGE_UPDATE_BYTES,
    },
  ])(
    'opens the checklist straight away for $label on mobile',
    ({ deviceType, bytes }) => {
      const result = buildResult(deviceType, bytes);
      const onConfirmClick = jest.fn();
      render(
        <FirmwareChangeLogView
          result={result}
          onConfirmClick={onConfirmClick}
        />,
      );

      tapUpdateNow();

      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(mockShowCheckList).toHaveBeenCalledTimes(1);
      expect(mockShowCheckList).toHaveBeenCalledWith({ result });
      expect(onConfirmClick).toHaveBeenCalledTimes(1);
    },
  );

  it('retries without the suggestion', async () => {
    const onRetryClick = jest.fn(async () => {});
    render(
      <FirmwareChangeLogView
        result={buildResult(EDeviceType.Pro2)}
        onRetryClick={onRetryClick}
      />,
    );

    tapUpdateNow();
    await settleHandlers();

    expect(onRetryClick).toHaveBeenCalledTimes(1);
    expect(mockDialogShow).not.toHaveBeenCalled();
    expect(mockSetStepInfo).not.toHaveBeenCalled();
    expect(mockShowCheckList).not.toHaveBeenCalled();
  });

  describe('on desktop', () => {
    beforeEach(() => {
      mockIsNative = false;
      mockIsDesktop = true;
    });

    it('shows the single-device warning before the checklist and allows retry', async () => {
      mockDetectUSBDeviceAvailability.mockRejectedValueOnce({
        $isHardwareError: true,
        code: HardwareErrorCode.FirmwareUpdateLimitOneDevice,
      });
      const result = buildResult(EDeviceType.Classic1s);
      render(<FirmwareChangeLogView result={result} />);
      tapUpdateNow();
      await waitFor(() =>
        expect(mockDialogShow).toHaveBeenCalledWith(
          expect.objectContaining({
            description:
              ETranslations.update_only_one_usb_device_supported_for_upgrade,
            showCancelButton: false,
          }),
        ),
      );
      expect(mockShowCheckList).not.toHaveBeenCalled();
      expect(mockSetStepInfo).not.toHaveBeenCalled();
      tapUpdateNow();
      await waitFor(() =>
        expect(mockShowCheckList).toHaveBeenCalledWith({ result }),
      );
    });

    it('opens the checklist without the suggestion when USB is available', async () => {
      const result = buildResult(EDeviceType.Pro2);
      const onConfirmClick = jest.fn();
      render(
        <FirmwareChangeLogView
          result={result}
          onConfirmClick={onConfirmClick}
        />,
      );

      tapUpdateNow();
      await waitFor(() => {
        expect(mockShowCheckList).toHaveBeenCalledTimes(1);
      });

      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(mockShowCheckList).toHaveBeenCalledWith({ result });
      expect(onConfirmClick).toHaveBeenCalledTimes(1);
    });

    it('opens firmware recovery for a loader with a nonempty temporary path', async () => {
      mockDetectUSBDeviceAvailability.mockImplementation(
        async (params) =>
          (params as { bootloaderRecoveryDeviceType?: EDeviceType })
            .bootloaderRecoveryDeviceType === EDeviceType.Classic1s,
      );
      const result = {
        ...buildResult(EDeviceType.Classic1s),
        originalConnectId: '000000000000000000000000',
        isBootloaderMode: true,
        features: { mode: 'bootloader' },
      } as ICheckAllFirmwareReleaseResult;
      render(<FirmwareChangeLogView result={result} />);
      tapUpdateNow();
      await waitFor(() =>
        expect(mockShowCheckList).toHaveBeenCalledWith({ result }),
      );
      expect(mockDetectUSBDeviceAvailability).toHaveBeenCalledWith({
        connectId: result.originalConnectId,
        connectProtocol: 'V1',
        bootloaderRecoveryDeviceType: EDeviceType.Classic1s,
      });
      expect(mockDialogShow).not.toHaveBeenCalled();
    });

    it('prepares onboarding recovery for a loader with a nonempty temporary path', async () => {
      mockDetectUSBDeviceAvailability.mockImplementation(
        async (params) =>
          (params as { bootloaderRecoveryDeviceType?: EDeviceType })
            .bootloaderRecoveryDeviceType === EDeviceType.Classic1s,
      );
      const { result } = renderHook(() =>
        usePrepareUSBConnectForFirmwareUpdate(),
      );
      await expect(
        result.current.prepareUSBConnect({
          device: {
            connectId: '000000000000000000000000',
            deviceType: EDeviceType.Classic1s,
            uuid: '',
            deviceId: null,
            name: 'OneKey Classic 1S',
            commType: 'webusb',
          },
          features: {
            mode: 'bootloader',
          } as ICheckAllFirmwareReleaseResult['features'],
        }),
      ).resolves.toMatchObject({ connectId: '000000000000000000000000' });
      expect(mockDetectUSBDeviceAvailability).toHaveBeenCalledWith({
        connectId: '000000000000000000000000',
        connectProtocol: 'V1',
        bootloaderRecoveryDeviceType: EDeviceType.Classic1s,
      });
      expect(mockDialogShow).not.toHaveBeenCalled();
    });

    it('requires the selected Pro 2 USB target before opening the checklist or install page', async () => {
      mockDetectUSBDeviceAvailability.mockResolvedValue(false);
      const onConfirmClick = jest.fn();
      const result = {
        ...buildResult(EDeviceType.Pro2),
        originalConnectId: 'PRO2_BLE_ENDPOINT',
        features: { serialNo: 'PRO2_TARGET_SERIAL' },
      } as ICheckAllFirmwareReleaseResult;
      render(
        <FirmwareChangeLogView
          result={result}
          onConfirmClick={onConfirmClick}
        />,
      );

      tapUpdateNow();
      await waitFor(() => {
        expect(mockDialogShow).toHaveBeenCalledTimes(1);
      });
      await settleHandlers();

      expect(lastDialogProps()).toMatchObject({
        title: ETranslations.upgrade_use_usb,
        description: ETranslations.upgrade_recommend_usb,
        onConfirmText: ETranslations.global_got_it,
        showCancelButton: false,
      });
      expect(mockDetectUSBDeviceAvailability).toHaveBeenCalledWith({
        connectId: 'PRO2_TARGET_SERIAL',
        connectProtocol: 'V2',
      });
      expect(mockSetStepInfo).not.toHaveBeenCalled();
      expect(mockShowCheckList).not.toHaveBeenCalled();
      expect(onConfirmClick).not.toHaveBeenCalled();
    });
  });
});
