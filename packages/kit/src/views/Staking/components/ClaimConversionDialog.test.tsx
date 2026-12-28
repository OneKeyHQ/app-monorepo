/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';
import { createIntl } from 'react-intl';

import { Dialog } from '@onekeyhq/components';
import { loadLocaleMessages } from '@onekeyhq/shared/src/locale/localeLoaders';
import type { IEarnServerOrderWaitResult } from '@onekeyhq/shared/types/staking';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';

import { runClaimConversion } from './ClaimConversionDialog';

import type { IClaimConversionParams } from './ClaimConversionDialog';

jest.mock('@onekeyhq/components', () => ({
  Dialog: { show: jest.fn() },
  Spinner: () => <span role="progressbar" />,
  YStack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      requestServerExecutedClaim: jest.fn(),
      waitForServerExecutedOrder: jest.fn(),
    },
  },
}));

it.each(['success', 'failed'] as const)(
  'shows only a spinner while converting and stays dismissed after %s',
  async (status) => {
    jest.clearAllMocks();
    const show = jest.mocked(Dialog.show);
    const service = jest.mocked(backgroundApiProxy.serviceStaking);
    let settle!: (result: IEarnServerOrderWaitResult) => void;
    const waiting = new Promise<IEarnServerOrderWaitResult>((resolve) => {
      settle = resolve;
    });
    service.requestServerExecutedClaim.mockResolvedValue({
      status: 'accepted',
      orderId: 'order-a',
    });
    const waitForOrder = jest
      .spyOn(service, 'waitForServerExecutedOrder')
      .mockReturnValue(waiting);
    const close = jest.fn();
    show.mockReturnValue({
      close,
      getForm: () => undefined,
      isExist: () => true,
    });
    const params: IClaimConversionParams = {
      isCurrent: () => true,
      intl: createIntl({
        locale: 'zh-CN',
        messages: await loadLocaleMessages('zh-CN'),
      }),
      request: {
        accountId: 'account-a',
        expectedAccountAddress: '0xaccount',
        networkId: 'evm--56',
        provider: 'unitas',
        symbol: 'USDT',
        vault: 'vault-a',
        identity: 'convert',
      },
      symbol: 'USDT',
      amount: '1',
    };
    const outcome = runClaimConversion(params);
    const progress = show.mock.calls[0][0];
    expect(progress.title).toBe('正在换回 USDT');
    const { container } = render(progress.renderContent);
    expect(screen.getByRole('progressbar')).toBeTruthy();
    expect(container.textContent).toBe('');
    await Promise.resolve();
    expect(screen.getByRole('progressbar')).toBeTruthy();
    expect(container.textContent).toBe('');
    await progress.onClose?.();
    await expect(outcome).resolves.toBe('dismissed');
    expect(waitForOrder).toHaveBeenCalledWith({
      accountId: 'account-a',
      expectedAccountAddress: '0xaccount',
      networkId: 'evm--56',
      orderId: 'order-a',
      refreshScope: { provider: 'unitas', vault: 'vault-a' },
    });
    settle({ status });
    await waiting;
    await Promise.resolve();
    expect(show).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
  },
);
