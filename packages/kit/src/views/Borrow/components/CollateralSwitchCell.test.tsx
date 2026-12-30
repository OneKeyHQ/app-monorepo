/* eslint-disable import/first */

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { Text, View } =
    jest.requireActual<typeof import('react-native')>('react-native');
  const dialogShow = jest.fn();
  const toastWarning = jest.fn();
  (globalThis as Record<string, unknown>).__collateralCellComponentsMock = {
    dialogShow,
    toastWarning,
  };
  const DialogFooter = (_props: {
    onConfirm: () => Promise<void>;
    confirmButtonProps?: { disabled?: boolean; loading?: boolean };
  }) =>
    React.createElement(View, {
      testID: 'mock-collateral-dialog-footer',
    });
  return {
    __esModule: true,
    Dialog: { show: dialogShow, Footer: DialogFooter },
    ESwitchSize: {
      extraSmall: 'extraSmall',
      small: 'small',
      large: 'large',
    },
    SizableText: Text,
    Spinner: (props: Record<string, unknown>) =>
      React.createElement(View, props),
    Stack: View,
    Switch: (props: Record<string, unknown>) =>
      React.createElement(View, props),
    Toast: { warning: toastWarning },
    YStack: View,
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => {
  const getBorrowTransactionConfirmation = jest.fn();
  const getAccountAddressForApi = jest.fn();
  (globalThis as Record<string, unknown>).__collateralCellServiceMock = {
    getBorrowTransactionConfirmation,
    getAccountAddressForApi,
  };
  return {
    __esModule: true,
    default: {
      serviceAccount: { getAccountAddressForApi },
      serviceStaking: {
        getBorrowTransactionConfirmation,
      },
    },
  };
});

jest.mock('@onekeyhq/kit/src/components/DeFi/DeFiActionTxConfirmResult', () => {
  const showDeFiActionTxConfirmDialog = jest.fn();
  const getLastSignedTxid = jest.fn(
    (data?: Array<{ signedTx?: { txid?: string } }>) =>
      data?.[data.length - 1]?.signedTx?.txid,
  );
  (globalThis as Record<string, unknown>).__collateralCellFinalStatusMock = {
    getLastSignedTxid,
    showDeFiActionTxConfirmDialog,
  };
  return {
    __esModule: true,
    getLastSignedTxid,
    showDeFiActionTxConfirmDialog,
  };
});

jest.mock('@onekeyhq/kit/src/utils/waitForTxFinalStatus', () => {
  const waitForTxFinalStatus = jest.fn();
  (globalThis as Record<string, unknown>).__collateralCellWaitStatusMock =
    waitForTxFinalStatus;
  return { __esModule: true, waitForTxFinalStatus };
});

jest.mock('@onekeyhq/shared/src/utils/earnUtils', () => ({
  __esModule: true,
  default: {
    getEarnProviderName: ({ providerName }: { providerName: string }) =>
      providerName,
    normalizeBorrowAddress: ({
      networkId,
      address,
    }: {
      networkId: string;
      address: string;
    }) => (networkId.startsWith('evm--') ? address.toLowerCase() : address),
  },
}));

jest.mock('../BorrowProvider', () => {
  const useBorrowContext = jest.fn();
  (globalThis as Record<string, unknown>).__collateralCellContextMock =
    useBorrowContext;
  return {
    __esModule: true,
    useBorrowContext,
  };
});

jest.mock('../hooks/useUniversalBorrowHooks', () => {
  const setCollateral = jest.fn();
  const useUniversalBorrowSetCollateral = jest.fn(() => setCollateral);
  (globalThis as Record<string, unknown>).__collateralCellSetCollateralMock = {
    setCollateral,
    useUniversalBorrowSetCollateral,
  };
  return {
    __esModule: true,
    useUniversalBorrowSetCollateral,
  };
});

jest.mock(
  './ManagePosition/modules/InfoDisplaySection/HealthFactorInfo',
  () => ({
    __esModule: true,
    HealthFactorInfo: () => null,
  }),
);

import type { ReactElement } from 'react';

import { act, render } from '@testing-library/react-native';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import type {
  IBorrowReserveItem,
  IStakingInfo,
} from '@onekeyhq/shared/types/staking';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import { CollateralSwitchCell } from './CollateralSwitchCell';

type ISuppliedAsset = IBorrowReserveItem['supplied']['assets'][number];

const componentsMock = (globalThis as Record<string, unknown>)
  .__collateralCellComponentsMock as {
  dialogShow: jest.Mock;
  toastWarning: jest.Mock;
};
const finalStatusMocks = (globalThis as Record<string, unknown>)
  .__collateralCellFinalStatusMock as {
  getLastSignedTxid: jest.Mock;
  showDeFiActionTxConfirmDialog: jest.Mock;
};
const waitStatusMock = (globalThis as Record<string, unknown>)
  .__collateralCellWaitStatusMock as jest.Mock;
const contextMock = (globalThis as Record<string, unknown>)
  .__collateralCellContextMock as jest.Mock;
const serviceMock = (globalThis as Record<string, unknown>)
  .__collateralCellServiceMock as {
  getBorrowTransactionConfirmation: jest.Mock;
  getAccountAddressForApi: jest.Mock;
};
const setCollateralMocks = (globalThis as Record<string, unknown>)
  .__collateralCellSetCollateralMock as {
  setCollateral: jest.Mock;
  useUniversalBorrowSetCollateral: jest.Mock;
};

const switchTestId = 'borrow-supplied-collateral-switch';
const pendingSetCollateralTx = {
  stakingInfo: { tags: ['borrow:aave:setCollateral'] },
};
const scopedPendingSetCollateralTx = {
  stakingInfo: {
    tags: [
      'borrow:aave:setCollateral',
      'borrow:aave:setCollateral:v1:evm--1:0xmarket:0xusde',
    ],
  },
};
const successData = [
  {
    signedTx: { txid: '0xset-collateral' },
    decodedTx: { txid: '0xset-collateral', status: 'Pending' },
  },
] as ISendTxOnSuccessData[];

type ITestDialogOptions = {
  onClose?: () => void;
  renderContent: ReactElement<{
    onConfirm: () => Promise<void>;
  }>;
};

function createSuppliedAsset(
  usageAsCollateral: boolean,
  reserveAddress = '0xreserve',
): ISuppliedAsset {
  return {
    reserveAddress,
    usageAsCollateral,
    canBeCollateral: true,
    token: { symbol: 'USDC' },
  } as unknown as ISuppliedAsset;
}

// Renders the switch, but disabled: Aave lets an inactive position turn on
// only while the backend reports it eligible.
function createIneligibleSuppliedAsset(
  reserveAddress = '0xreserve',
): ISuppliedAsset {
  return {
    reserveAddress,
    usageAsCollateral: false,
    canBeCollateral: false,
    token: { symbol: 'USDC' },
  } as unknown as ISuppliedAsset;
}

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((innerResolve, innerReject) => {
    resolve = innerResolve;
    reject = innerReject;
  });
  return { promise, resolve, reject };
}

describe('CollateralSwitchCell settlement guard', () => {
  let refreshAllBorrowData: jest.Mock;
  let borrowContext: {
    market: {
      networkId: string;
      provider: string;
      marketAddress: string;
      logoURI: string;
    };
    earnAccount: {
      data: {
        accountId?: string;
        networkId?: string;
        accountAddress?: string;
        account: { id: string };
      };
    };
    pendingTxs: Array<{ stakingInfo: { tags: string[] } }>;
    refreshAllBorrowData: jest.Mock;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    componentsMock.dialogShow.mockReset();
    componentsMock.toastWarning.mockReset();
    finalStatusMocks.getLastSignedTxid.mockClear();
    finalStatusMocks.showDeFiActionTxConfirmDialog.mockReset();
    waitStatusMock.mockReset();
    waitStatusMock.mockResolvedValue(undefined);
    contextMock.mockReset();
    serviceMock.getBorrowTransactionConfirmation.mockReset();
    serviceMock.getAccountAddressForApi.mockReset();
    serviceMock.getAccountAddressForApi.mockResolvedValue('0xResolvedOwner');
    serviceMock.getBorrowTransactionConfirmation.mockResolvedValue({
      canBeCollateral: true,
    });
    setCollateralMocks.setCollateral.mockReset();
    setCollateralMocks.useUniversalBorrowSetCollateral.mockClear();

    refreshAllBorrowData = jest.fn(async () => undefined);
    borrowContext = {
      market: {
        networkId: 'evm--1',
        provider: 'aave',
        marketAddress: '0xmarket',
        logoURI: 'https://example.com/aave.png',
      },
      earnAccount: { data: { account: { id: 'account-1' } } },
      pendingTxs: [],
      refreshAllBorrowData,
    };
    contextMock.mockImplementation(() => borrowContext);
    setCollateralMocks.setCollateral.mockResolvedValue(undefined);
    componentsMock.dialogShow.mockImplementation(
      (options: {
        onClose?: () => void;
        renderContent: { props: { onConfirm: () => Promise<void> } };
      }) => {
        const dialog = {
          close: jest.fn(async () => options.onClose?.()),
        };
        void Promise.resolve().then(() =>
          options.renderContent.props.onConfirm(),
        );
        return dialog;
      },
    );
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const getSwitch = (view: ReturnType<typeof render>) =>
    view.UNSAFE_root.findByProps({ testID: switchTestId });

  async function submitToggle(view: ReturnType<typeof render>) {
    await act(async () => {
      const { onChange } = getSwitch(view).props as { onChange: () => void };
      onChange();
      await flushMicrotasks();
    });
    expect(setCollateralMocks.setCollateral).toHaveBeenCalledTimes(1);
  }

  function getSetCollateralCallbacks() {
    return setCollateralMocks.setCollateral.mock.calls[0][0] as {
      stakingInfo: IStakingInfo;
      onSuccess: (data: ISendTxOnSuccessData[]) => void;
      onFail: () => void;
      onCancel: () => void;
    };
  }

  it('uses the shared native switch without a competing row handler on iOS', () => {
    jest.replaceProperty(platformEnv, 'isNative', true);
    jest.replaceProperty(platformEnv, 'isNativeIOS', true);

    const view = render(
      <CollateralSwitchCell item={createSuppliedAsset(true)} eModeId={1} />,
    );

    expect(getSwitch(view).props.native).toBeUndefined();
    expect(getSwitch(view).props.size).toBe('extraSmall');
    expect(
      view.UNSAFE_root.findAll(
        (node) => typeof node.props.onPress === 'function',
      ),
    ).toHaveLength(0);
  });

  // A disabled Tamagui switch attaches no press events and no responder claim,
  // so without a handler here the touch reaches the position card behind the
  // cell and toggles it. Only when disabled: an enabled switch must keep
  // winning the responder as the deeper claimant.
  it('claims the touch on native only while the switch is disabled', () => {
    jest.replaceProperty(platformEnv, 'isNative', true);
    jest.replaceProperty(platformEnv, 'isNativeIOS', true);

    const view = render(
      <CollateralSwitchCell
        item={createIneligibleSuppliedAsset()}
        eModeId={1}
      />,
    );

    expect(getSwitch(view).props.disabled).toBe(true);
    const handlers = view.UNSAFE_root.findAll(
      (node) => typeof node.props.onPress === 'function',
    );
    expect(handlers).toHaveLength(1);
    expect(handlers[0].props.position).toBe('relative');
  });

  it('keeps both Android switch parents mounted as the preview ends', async () => {
    jest.replaceProperty(platformEnv, 'isNative', true);
    jest.replaceProperty(platformEnv, 'isNativeAndroid', true);
    const preview = createDeferred<{ canBeCollateral: boolean }>();
    serviceMock.getBorrowTransactionConfirmation.mockReturnValueOnce(
      preview.promise,
    );
    componentsMock.dialogShow.mockReturnValue({ close: jest.fn() });
    const view = render(
      <CollateralSwitchCell item={createSuppliedAsset(false)} eModeId={1} />,
    );
    const checkParents = (opacity: number) => {
      const outer = view.UNSAFE_root.findByProps({ position: 'relative' });
      const inner = outer.findByProps({ opacity });
      expect(outer.props.collapsable).toBe(false);
      expect(inner.props.collapsable).toBe(false);
      expect(inner.findByProps({ testID: switchTestId }).props.disabled).toBe(
        opacity === 0,
      );
    };

    await act(async () => {
      const { onChange } = getSwitch(view).props as { onChange: () => void };
      onChange();
      await flushMicrotasks();
    });
    checkParents(0);
    await act(async () => {
      preview.resolve({ canBeCollateral: true });
      await flushMicrotasks();
    });
    checkParents(1);
    expect(setCollateralMocks.setCollateral).not.toHaveBeenCalled();
  });

  it('claims it on Android too, where the platform control may not', () => {
    jest.replaceProperty(platformEnv, 'isNative', true);
    jest.replaceProperty(platformEnv, 'isNativeIOS', false);

    const view = render(
      <CollateralSwitchCell
        item={createIneligibleSuppliedAsset()}
        eModeId={1}
      />,
    );

    expect(
      view.UNSAFE_root.findAll(
        (node) => typeof node.props.onPress === 'function',
      ),
    ).toHaveLength(1);
  });

  it('stops desktop row propagation without cancelling the switch event', () => {
    jest.replaceProperty(platformEnv, 'isNative', false);
    jest.replaceProperty(platformEnv, 'isNativeIOS', false);

    const view = render(
      <CollateralSwitchCell item={createSuppliedAsset(true)} eModeId={1} />,
    );
    const [rowHandler] = view.UNSAFE_root.findAll(
      (node) => typeof node.props.onPress === 'function',
    );
    const stopPropagation = jest.fn();
    const preventDefault = jest.fn();

    const onPress = rowHandler?.props.onPress as
      | ((event: {
          stopPropagation: () => void;
          preventDefault: () => void;
        }) => void)
      | undefined;
    onPress?.({ stopPropagation, preventDefault });

    expect(getSwitch(view).props.native).toBeUndefined();
    expect(stopPropagation).toHaveBeenCalledTimes(1);
    expect(preventDefault).not.toHaveBeenCalled();
  });

  // A padded halo pulled back with a negative margin lands outside this view's
  // parent, where Android never hit-tests and hitSlop is ignored, while on web
  // it swallowed the desktop row press and overhung the next column.
  it('keeps the press target on the track instead of a padded halo', () => {
    const view = render(
      <CollateralSwitchCell item={createSuppliedAsset(false)} eModeId={0} />,
    );
    const wrapper = view.UNSAFE_getByProps({ position: 'relative' });

    // Every spelling, not just the shorthand the halo happened to use: a
    // longhand px/py/margin would reintroduce the same overhang.
    const spacing = [
      'm',
      'margin',
      'mx',
      'my',
      'ml',
      'mr',
      'mt',
      'mb',
      'marginHorizontal',
      'marginVertical',
      'p',
      'padding',
      'px',
      'py',
      'pl',
      'pr',
      'pt',
      'pb',
      'paddingHorizontal',
      'paddingVertical',
      'hitSlop',
    ] as const;
    const set = spacing.filter(
      (key) => (wrapper.props as Record<string, unknown>)[key] !== undefined,
    );

    expect(set).toEqual([]);
  });

  it('uses the top-level account id and preserves eModeId=0 when enabling', async () => {
    borrowContext.earnAccount.data.accountId = 'top-level-account';
    const view = render(
      <CollateralSwitchCell item={createSuppliedAsset(false)} eModeId={0} />,
    );

    await submitToggle(view);

    expect(
      setCollateralMocks.useUniversalBorrowSetCollateral,
    ).toHaveBeenLastCalledWith(
      expect.objectContaining({
        networkId: 'evm--1',
        accountId: 'top-level-account',
      }),
    );
    expect(setCollateralMocks.setCollateral).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'aave',
        marketAddress: '0xmarket',
        reserveAddress: '0xreserve',
        useAsCollateral: true,
        eModeId: 0,
        stakingInfo: expect.objectContaining({
          tags: expect.arrayContaining([
            'borrow:aave:setCollateral',
            'borrow:aave:setCollateral:v1:evm--1:0xmarket:0xreserve',
          ]),
        }),
      }),
    );
  });

  it.each([
    ['evm--1', '0xowner'],
    ['evm--137', undefined],
  ])(
    'only forwards an address resolved for the current network %s',
    (networkId, expectedAddress) => {
      borrowContext.earnAccount.data.networkId = networkId;
      borrowContext.earnAccount.data.accountAddress = '0xowner';
      render(<CollateralSwitchCell item={createSuppliedAsset(false)} />);
      expect(
        setCollateralMocks.useUniversalBorrowSetCollateral,
      ).toHaveBeenLastCalledWith(
        expect.objectContaining({
          accountId: 'account-1',
          networkId: 'evm--1',
          accountAddress: expectedAddress,
        }),
      );
    },
  );

  it('ignores collateral eligibility and omits eModeId when disabling', async () => {
    serviceMock.getBorrowTransactionConfirmation.mockResolvedValue({
      canBeCollateral: false,
      liquidationRisk: false,
    });
    const view = render(
      <CollateralSwitchCell item={createSuppliedAsset(true)} eModeId={1} />,
    );

    await submitToggle(view);

    const request = setCollateralMocks.setCollateral.mock.calls[0][0] as {
      useAsCollateral: boolean;
      eModeId?: number;
    };
    expect(request.useAsCollateral).toBe(false);
    expect(request).not.toHaveProperty('eModeId');
  });

  it('enables collateral during an active eMode regardless of category membership (v3.2 semantics)', async () => {
    const view = render(
      <CollateralSwitchCell item={createSuppliedAsset(false)} eModeId={1} />,
    );

    expect(getSwitch(view).props.disabled).toBe(false);
    await submitToggle(view);

    expect(componentsMock.dialogShow).toHaveBeenCalledTimes(1);
    expect(setCollateralMocks.setCollateral).toHaveBeenCalledWith(
      expect.objectContaining({
        useAsCollateral: true,
        eModeId: 1,
      }),
    );
  });

  it('keeps an unsupported Aave native position visible but disables collateral changes', () => {
    borrowContext.market = {
      ...borrowContext.market,
      networkId: 'evm--10',
    };

    const view = render(
      <CollateralSwitchCell item={createSuppliedAsset(true, '')} eModeId={1} />,
    );

    expect(getSwitch(view).props.disabled).toBe(true);
  });

  it('disables only the reserve matched by a scoped pending transaction', () => {
    borrowContext.pendingTxs = [scopedPendingSetCollateralTx];

    const matchingView = render(
      <CollateralSwitchCell
        item={createSuppliedAsset(true, '0xUsDe')}
        eModeId={1}
      />,
    );
    const siblingView = render(
      <CollateralSwitchCell
        item={createSuppliedAsset(true, '0xUsDt')}
        eModeId={1}
      />,
    );

    expect(getSwitch(matchingView).props.disabled).toBe(true);
    expect(getSwitch(siblingView).props.disabled).toBe(false);
  });

  it.each([
    ['same reserve', '0xUsDe', false],
    ['another reserve', '0xUsDt', true],
  ])(
    'rechecks pending transactions arriving while confirming for %s',
    async (_label, reserveAddress, shouldSubmit) => {
      let dialogOptions: ITestDialogOptions | undefined;
      componentsMock.dialogShow.mockImplementation(
        (options: ITestDialogOptions) => {
          dialogOptions = options;
          return { close: jest.fn(async () => options.onClose?.()) };
        },
      );
      const item = createSuppliedAsset(false, reserveAddress);
      const view = render(<CollateralSwitchCell item={item} eModeId={1} />);
      await act(async () => {
        const { onChange } = getSwitch(view).props as { onChange: () => void };
        onChange();
        await flushMicrotasks();
      });
      expect(dialogOptions).toBeDefined();
      borrowContext.pendingTxs = [scopedPendingSetCollateralTx];
      view.rerender(<CollateralSwitchCell item={item} eModeId={1} />);
      await act(async () => {
        await dialogOptions?.renderContent.props.onConfirm();
        await flushMicrotasks();
      });
      expect(setCollateralMocks.setCollateral).toHaveBeenCalledTimes(
        shouldSubmit ? 1 : 0,
      );
    },
  );

  it('allows a successful preview that omits optional collateral eligibility', async () => {
    serviceMock.getBorrowTransactionConfirmation.mockResolvedValue({
      healthFactor: {
        current: { title: { text: '22.39' } },
        latest: { title: { text: '24.18' } },
      },
    });
    const view = render(
      <CollateralSwitchCell item={createSuppliedAsset(false)} eModeId={0} />,
    );

    await submitToggle(view);
  });

  it.each([
    [
      'the live preview rejects collateral eligibility',
      { canBeCollateral: false },
      true,
      false,
    ],
    ['the live preview is unavailable', undefined, true, false],
    ['the disable preview is unavailable', undefined, true, true],
    [
      'the live preview reports liquidation risk',
      { canBeCollateral: true, liquidationRisk: true },
      false,
      true,
    ],
  ])(
    'blocks confirmation when %s',
    async (_title, confirmation, showsUnavailable, usageAsCollateral) => {
      serviceMock.getBorrowTransactionConfirmation.mockResolvedValue(
        confirmation,
      );
      let dialogOptions: ITestDialogOptions | undefined;
      const close = jest.fn(async () => dialogOptions?.onClose?.());
      componentsMock.dialogShow.mockImplementation(
        (options: ITestDialogOptions) => {
          dialogOptions = options;
          return { close };
        },
      );
      const view = render(
        <CollateralSwitchCell
          item={createSuppliedAsset(usageAsCollateral)}
          eModeId={1}
        />,
      );

      await act(async () => {
        const { onChange } = getSwitch(view).props as { onChange: () => void };
        onChange();
        await flushMicrotasks();
      });

      expect(dialogOptions).toBeDefined();
      const contentView = render(dialogOptions?.renderContent as ReactElement);
      const unavailableMessages = contentView.UNSAFE_root.findAll(
        (node) => node.props.children === 'defi_action_unavailable__msg',
      );
      expect(unavailableMessages.length > 0).toBe(showsUnavailable);
      const [footer] = contentView.UNSAFE_root.findAll(
        (node) =>
          node.props.confirmButtonProps?.disabled === true &&
          typeof node.props.onConfirm === 'function',
      );
      expect(footer).toBeDefined();
      const onConfirm = footer?.props.onConfirm as
        | (() => Promise<void>)
        | undefined;
      expect(onConfirm).toEqual(expect.any(Function));

      await act(async () => {
        await onConfirm?.();
        await flushMicrotasks();
      });
      expect(close).not.toHaveBeenCalled();
      expect(setCollateralMocks.setCollateral).not.toHaveBeenCalled();

      await act(async () => {
        dialogOptions?.onClose?.();
        await flushMicrotasks();
      });
    },
  );

  it.each([
    { scope: 'eMode', oldFinishesFirst: true, oldFails: false },
    { scope: 'eMode', oldFinishesFirst: true, oldFails: true },
    { scope: 'eMode', oldFinishesFirst: false, oldFails: false },
    { scope: 'account', oldFinishesFirst: true, oldFails: false },
    { scope: 'market', oldFinishesFirst: true, oldFails: false },
  ])(
    'releases a stale $scope preview without unlocking the new operation ($oldFinishesFirst, $oldFails)',
    async ({ scope, oldFinishesFirst, oldFails }) => {
      const oldPreview = createDeferred<{ canBeCollateral: boolean }>();
      const newPreview = createDeferred<{ canBeCollateral: boolean }>();
      serviceMock.getBorrowTransactionConfirmation
        .mockReturnValueOnce(oldPreview.promise)
        .mockReturnValueOnce(newPreview.promise);
      let dialogOptions: ITestDialogOptions | undefined;
      componentsMock.dialogShow.mockImplementation(
        (options: ITestDialogOptions) => {
          dialogOptions = options;
          return { close: jest.fn(async () => options.onClose?.()) };
        },
      );
      const item = createSuppliedAsset(false);
      const view = render(<CollateralSwitchCell item={item} eModeId={1} />);
      const toggle = async () => {
        await act(async () => {
          const { onChange } = getSwitch(view).props as {
            onChange: () => void;
          };
          onChange();
          await flushMicrotasks();
        });
      };
      await toggle();
      expect(getSwitch(view).props.disabled).toBe(true);

      if (scope === 'account') {
        borrowContext = {
          ...borrowContext,
          earnAccount: { data: { account: { id: 'account-2' } } },
        };
      } else if (scope === 'market') {
        borrowContext = {
          ...borrowContext,
          market: { ...borrowContext.market, marketAddress: '0xother-market' },
        };
      }
      view.rerender(
        <CollateralSwitchCell
          item={item}
          eModeId={scope === 'eMode' ? 2 : 1}
        />,
      );
      expect(getSwitch(view).props.disabled).toBe(false);
      await toggle();
      await toggle();
      expect(
        serviceMock.getBorrowTransactionConfirmation,
      ).toHaveBeenCalledTimes(2);

      const finishOldPreview = async () => {
        await act(async () => {
          if (oldFails) {
            oldPreview.reject(new Error('stale preview failed'));
          } else {
            oldPreview.resolve({ canBeCollateral: true });
          }
          await flushMicrotasks();
        });
      };
      if (oldFinishesFirst) {
        await finishOldPreview();
        expect(getSwitch(view).props.disabled).toBe(true);
        expect(componentsMock.dialogShow).not.toHaveBeenCalled();
        await toggle();
        expect(
          serviceMock.getBorrowTransactionConfirmation,
        ).toHaveBeenCalledTimes(2);
      }
      await act(async () => {
        newPreview.resolve({ canBeCollateral: true });
        await flushMicrotasks();
      });
      expect(componentsMock.dialogShow).toHaveBeenCalledTimes(1);
      expect(getSwitch(view).props.disabled).toBe(false);
      if (!oldFinishesFirst) {
        await finishOldPreview();
      }
      await toggle();
      expect(
        serviceMock.getBorrowTransactionConfirmation,
      ).toHaveBeenCalledTimes(2);
      expect(componentsMock.dialogShow).toHaveBeenCalledTimes(1);
      expect(setCollateralMocks.setCollateral).not.toHaveBeenCalled();

      await act(async () => {
        dialogOptions?.onClose?.();
        await flushMicrotasks();
      });
      await toggle();
      expect(
        serviceMock.getBorrowTransactionConfirmation,
      ).toHaveBeenCalledTimes(3);
      expect(setCollateralMocks.setCollateral).not.toHaveBeenCalled();
    },
  );

  it('does not build after an account and market scope ABA transition', async () => {
    let dialogOptions: ITestDialogOptions | undefined;
    const close = jest.fn(async () => dialogOptions?.onClose?.());
    componentsMock.dialogShow.mockImplementation(
      (options: ITestDialogOptions) => {
        dialogOptions = options;
        return { close };
      },
    );
    const item = createSuppliedAsset(false);
    const initialMarket = borrowContext.market;
    const initialEarnAccount = borrowContext.earnAccount;
    const view = render(<CollateralSwitchCell item={item} eModeId={1} />);

    await act(async () => {
      const { onChange } = getSwitch(view).props as { onChange: () => void };
      onChange();
      await flushMicrotasks();
    });

    borrowContext.market = {
      ...borrowContext.market,
      networkId: 'evm--137',
      marketAddress: '0xnext-market',
    };
    borrowContext.earnAccount = {
      data: {
        accountId: 'account-2',
        account: { id: 'account-2-fallback' },
      },
    };
    view.rerender(<CollateralSwitchCell item={item} eModeId={2} />);
    await act(flushMicrotasks);

    borrowContext.market = initialMarket;
    borrowContext.earnAccount = initialEarnAccount;
    view.rerender(<CollateralSwitchCell item={item} eModeId={1} />);
    await act(flushMicrotasks);

    await act(async () => {
      const { onChange } = getSwitch(view).props as { onChange: () => void };
      onChange();
      await flushMicrotasks();
    });
    expect(componentsMock.dialogShow).toHaveBeenCalledTimes(1);

    await act(async () => {
      await dialogOptions?.renderContent.props.onConfirm();
      await flushMicrotasks();
    });

    expect(close).toHaveBeenCalledTimes(1);
    expect(setCollateralMocks.setCollateral).not.toHaveBeenCalled();
  });

  it('does not build after an eMode scope ABA transition', async () => {
    let dialogOptions: ITestDialogOptions | undefined;
    const close = jest.fn(async () => dialogOptions?.onClose?.());
    componentsMock.dialogShow.mockImplementation(
      (options: ITestDialogOptions) => {
        dialogOptions = options;
        return { close };
      },
    );
    const item = createSuppliedAsset(false);
    const view = render(<CollateralSwitchCell item={item} eModeId={1} />);

    await act(async () => {
      const { onChange } = getSwitch(view).props as { onChange: () => void };
      onChange();
      await flushMicrotasks();
    });

    view.rerender(<CollateralSwitchCell item={item} eModeId={undefined} />);
    await act(flushMicrotasks);
    view.rerender(<CollateralSwitchCell item={item} eModeId={1} />);
    await act(flushMicrotasks);

    await act(async () => {
      await dialogOptions?.renderContent.props.onConfirm();
      await flushMicrotasks();
    });

    expect(close).toHaveBeenCalledTimes(1);
    expect(setCollateralMocks.setCollateral).not.toHaveBeenCalled();
  });

  it('retains an active submission while eMode status revalidates', async () => {
    const item = createSuppliedAsset(false);
    const view = render(<CollateralSwitchCell item={item} eModeId={1} />);

    await submitToggle(view);
    expect(getSwitch(view).props.disabled).toBe(true);

    view.rerender(<CollateralSwitchCell item={item} eModeId={undefined} />);
    await act(flushMicrotasks);
    view.rerender(<CollateralSwitchCell item={item} eModeId={1} />);
    await act(flushMicrotasks);

    expect(getSwitch(view).props.disabled).toBe(true);
    act(() => {
      getSetCollateralCallbacks().onFail();
    });
    expect(getSwitch(view).props.disabled).toBe(false);
  });

  it('keeps the active submission across EVM address casing changes', async () => {
    borrowContext.market = {
      ...borrowContext.market,
      marketAddress: '0xAbCd',
    };
    const initialItem = createSuppliedAsset(false, '0xDeF0');
    const view = render(
      <CollateralSwitchCell item={initialItem} eModeId={1} />,
    );

    await submitToggle(view);
    expect(getSwitch(view).props.disabled).toBe(true);

    borrowContext.market = {
      ...borrowContext.market,
      marketAddress: '0xabcd',
    };
    view.rerender(
      <CollateralSwitchCell
        item={createSuppliedAsset(false, '0xdef0')}
        eModeId={1}
      />,
    );
    await act(flushMicrotasks);

    expect(getSwitch(view).props.disabled).toBe(true);
    act(() => {
      getSetCollateralCallbacks().onFail();
    });
    expect(getSwitch(view).props.disabled).toBe(false);
  });

  it('does not open the old settlement dialog after an account switch', async () => {
    const item = createSuppliedAsset(false);
    const view = render(<CollateralSwitchCell item={item} eModeId={1} />);
    await submitToggle(view);
    const callbacks = getSetCollateralCallbacks();
    borrowContext.earnAccount = { data: { account: { id: 'account-2' } } };
    view.rerender(<CollateralSwitchCell item={item} eModeId={1} />);
    await act(async () => {
      callbacks.onSuccess(successData);
      await flushMicrotasks();
    });
    expect(
      finalStatusMocks.showDeFiActionTxConfirmDialog,
    ).not.toHaveBeenCalled();
    expect(waitStatusMock).not.toHaveBeenCalled();
  });

  it('settles a failed dialog close and allows the switch to retry', async () => {
    componentsMock.dialogShow.mockImplementation(
      (options: ITestDialogOptions) => {
        void Promise.resolve().then(() =>
          options.renderContent.props.onConfirm(),
        );
        return {
          close: jest.fn(async () => {
            throw new OneKeyLocalError('dialog close failed');
          }),
        };
      },
    );
    const view = render(
      <CollateralSwitchCell item={createSuppliedAsset(false)} eModeId={1} />,
    );

    await act(async () => {
      const { onChange } = getSwitch(view).props as { onChange: () => void };
      onChange();
      await flushMicrotasks();
    });
    expect(setCollateralMocks.setCollateral).not.toHaveBeenCalled();

    await act(async () => {
      const { onChange } = getSwitch(view).props as { onChange: () => void };
      onChange();
      await flushMicrotasks();
    });
    expect(componentsMock.dialogShow).toHaveBeenCalledTimes(2);
    expect(setCollateralMocks.setCollateral).not.toHaveBeenCalled();
  });

  it('releases the local guard only when the final transaction failed', async () => {
    finalStatusMocks.showDeFiActionTxConfirmDialog.mockResolvedValue(
      EOnChainHistoryTxStatus.Failed,
    );
    const view = render(
      <CollateralSwitchCell item={createSuppliedAsset(false)} eModeId={1} />,
    );

    await submitToggle(view);
    expect(getSwitch(view).props.disabled).toBe(true);

    await act(async () => {
      getSetCollateralCallbacks().onSuccess(successData);
      await flushMicrotasks();
    });

    expect(finalStatusMocks.showDeFiActionTxConfirmDialog).toHaveBeenCalledWith(
      {
        accountId: 'account-1',
        networkId: 'evm--1',
        expectedAccountAddress: '0xResolvedOwner',
        data: successData,
      },
    );
    expect(getSwitch(view).props.disabled).toBe(false);
    expect(refreshAllBorrowData).not.toHaveBeenCalled();
  });

  it('bounds stale-data refreshes and keeps the confirmed target optimistic', async () => {
    finalStatusMocks.showDeFiActionTxConfirmDialog.mockResolvedValue(
      EOnChainHistoryTxStatus.Success,
    );
    const staleItem = createSuppliedAsset(false);
    const view = render(<CollateralSwitchCell item={staleItem} eModeId={1} />);

    await submitToggle(view);
    await act(async () => {
      getSetCollateralCallbacks().onSuccess(successData);
      await flushMicrotasks();
    });
    expect(refreshAllBorrowData).toHaveBeenCalledTimes(1);

    borrowContext.pendingTxs = [pendingSetCollateralTx];
    view.rerender(<CollateralSwitchCell item={staleItem} eModeId={1} />);
    borrowContext.pendingTxs = [];
    view.rerender(<CollateralSwitchCell item={staleItem} eModeId={1} />);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await act(async () => {
        jest.advanceTimersByTime(3000);
        await flushMicrotasks();
      });
    }

    expect(refreshAllBorrowData).toHaveBeenCalledTimes(6);
    expect(componentsMock.toastWarning).toHaveBeenCalledTimes(1);
    expect(getSwitch(view).props.disabled).toBe(true);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await act(async () => {
        jest.advanceTimersByTime(15_000);
        await flushMicrotasks();
      });
    }

    expect(refreshAllBorrowData).toHaveBeenCalledTimes(9);
    expect(componentsMock.toastWarning).toHaveBeenCalledTimes(1);
    expect(getSwitch(view).props.value).toBe(true);
    expect(getSwitch(view).props.disabled).toBe(false);
    const refreshCountAfterSettlement = refreshAllBorrowData.mock.calls.length;
    await act(async () => {
      jest.advanceTimersByTime(60_000);
      await flushMicrotasks();
    });
    expect(refreshAllBorrowData).toHaveBeenCalledTimes(
      refreshCountAfterSettlement,
    );
  });

  it('rechecks an unknown dialog result by txid, then releases local polling', async () => {
    finalStatusMocks.showDeFiActionTxConfirmDialog.mockResolvedValue(undefined);
    borrowContext.earnAccount.data.networkId = 'evm--1';
    borrowContext.earnAccount.data.accountAddress = '0xOwner';
    const view = render(
      <CollateralSwitchCell item={createSuppliedAsset(false)} eModeId={1} />,
    );

    await submitToggle(view);
    await act(async () => {
      getSetCollateralCallbacks().onSuccess(successData);
      await flushMicrotasks();
    });

    expect(componentsMock.toastWarning).toHaveBeenCalledTimes(1);
    expect(finalStatusMocks.showDeFiActionTxConfirmDialog).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAccountAddress: '0xOwner' }),
    );
    expect(waitStatusMock).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'account-1',
        networkId: 'evm--1',
        txid: '0xset-collateral',
        expectedAccountAddress: '0xOwner',
        signal: expect.any(AbortSignal),
      }),
    );
    expect(refreshAllBorrowData).toHaveBeenCalledTimes(1);
    expect(getSwitch(view).props.disabled).toBe(false);
  });

  it('ignores a late final-status callback after reserves already settled', async () => {
    const finalStatus = createDeferred<undefined>();
    finalStatusMocks.showDeFiActionTxConfirmDialog.mockReturnValue(
      finalStatus.promise,
    );
    const view = render(
      <CollateralSwitchCell item={createSuppliedAsset(false)} eModeId={1} />,
    );

    await submitToggle(view);
    act(() => {
      getSetCollateralCallbacks().onSuccess(successData);
    });
    view.rerender(
      <CollateralSwitchCell item={createSuppliedAsset(true)} eModeId={1} />,
    );
    await act(flushMicrotasks);

    await act(async () => {
      finalStatus.resolve(undefined);
      await flushMicrotasks();
    });

    expect(getSwitch(view).props.value).toBe(true);
    expect(getSwitch(view).props.disabled).toBe(false);
    expect(componentsMock.toastWarning).not.toHaveBeenCalled();
    expect(refreshAllBorrowData).not.toHaveBeenCalled();
    expect(waitStatusMock).not.toHaveBeenCalled();
  });

  it('falls back to exact-tx settlement when the result dialog rejects', async () => {
    finalStatusMocks.showDeFiActionTxConfirmDialog.mockRejectedValue(
      new Error('result dialog failed'),
    );
    waitStatusMock.mockResolvedValue(EOnChainHistoryTxStatus.Success);
    const view = render(
      <CollateralSwitchCell item={createSuppliedAsset(false)} eModeId={1} />,
    );

    await submitToggle(view);
    expect(getSwitch(view).props.disabled).toBe(true);

    await act(async () => {
      getSetCollateralCallbacks().onSuccess(successData);
      await flushMicrotasks();
    });

    expect(waitStatusMock).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'account-1',
        networkId: 'evm--1',
        txid: '0xset-collateral',
        signal: expect.any(AbortSignal),
      }),
    );
    expect(refreshAllBorrowData).toHaveBeenCalledTimes(1);
    expect(componentsMock.toastWarning).not.toHaveBeenCalled();
    expect(getSwitch(view).props.value).toBe(true);
    expect(getSwitch(view).props.disabled).toBe(true);
  });
});
