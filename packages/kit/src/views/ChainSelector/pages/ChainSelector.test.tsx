/** @jest-environment jsdom */

import { act, render } from '@testing-library/react';

import type { IChainSelectorParams } from '@onekeyhq/shared/src/routes/chainSelector';

import ChainSelectorPage from './ChainSelector';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('../components/PureChainSelector', () => ({
  PureChainSelector: () => null,
}));

type IPageProps = Parameters<typeof ChainSelectorPage>[0];

function renderPage(params: IChainSelectorParams) {
  const setParams = jest.fn();
  const props = {
    route: { params },
    navigation: { setParams, goBack: jest.fn() },
  } as unknown as IPageProps;
  return { setParams, ...render(<ChainSelectorPage {...props} />) };
}

function deferred() {
  let resolve: (values: Record<string, string> | undefined) => void = () => {};
  const promise = new Promise<Record<string, string> | undefined>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('ChainSelectorPage network values request', () => {
  it('shows the values once the request settles with them', async () => {
    const request = deferred();
    const { setParams } = renderPage({ networkValuesRequest: request.promise });
    const values = { 'evm--1': '2.21' };

    expect(setParams).not.toHaveBeenCalled();
    await act(async () => {
      request.resolve(values);
      await request.promise;
    });

    expect(setParams).toHaveBeenCalledWith({
      networkValues: values,
      networkValuesRequest: undefined,
    });
  });

  it('keeps the page as it is when the request settles empty', async () => {
    const request = deferred();
    const { setParams } = renderPage({ networkValuesRequest: request.promise });

    await act(async () => {
      request.resolve(undefined);
      await request.promise;
    });

    expect(setParams).not.toHaveBeenCalled();
  });

  it('ignores values that arrive after the page closed', async () => {
    const request = deferred();
    const { setParams, unmount } = renderPage({
      networkValuesRequest: request.promise,
    });

    unmount();
    await act(async () => {
      request.resolve({ 'evm--1': '2.21' });
      await request.promise;
    });

    expect(setParams).not.toHaveBeenCalled();
  });
});
