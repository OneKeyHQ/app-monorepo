/**
 * @jest-environment jsdom
 */
import { renderHook } from '@testing-library/react';

import type { IServerNetwork } from '@onekeyhq/shared/types';

import { usePureChainSelectorSections } from './usePureChainSelectorSections';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('./useFuseSearch', () => ({
  useFuseSearch: () => () => [],
}));

describe('usePureChainSelectorSections', () => {
  it('groups existing network names with surrounding whitespace safely', () => {
    const networks = [
      { id: 'leading', name: ' TT Chain', isTestnet: false },
      { id: 'trailing', name: 'TT Chain ', isTestnet: false },
      { id: 'blank', name: ' \u00a0\u3000', isTestnet: false },
      { id: 'cjk', name: ' 中文链', isTestnet: false },
      { id: 'emoji', name: ' 🚀 Chain', isTestnet: false },
    ] as IServerNetwork[];

    const { result } = renderHook(() =>
      usePureChainSelectorSections({ networks, searchKey: '' }),
    );

    expect(
      result.current.sections.map((section) => ({
        title: section.title,
        ids: section.data.map((network) => network.id),
      })),
    ).toEqual([
      { title: '#', ids: ['blank'] },
      { title: 'T', ids: ['leading', 'trailing'] },
      { title: '中', ids: ['cjk'] },
      { title: '🚀', ids: ['emoji'] },
    ]);
  });

  it('lists the featured network first, then networks with assets, then A-Z', () => {
    const networks = [
      { id: 'arb', name: 'Arbitrum', isTestnet: false },
      { id: 'base', name: 'Base', isTestnet: false },
      { id: 'bnb', name: 'BNB Chain', isTestnet: false },
      { id: 'eth', name: 'Ethereum', isTestnet: false },
      { id: 'sol', name: 'Solana', isTestnet: false },
    ] as IServerNetwork[];

    const { result } = renderHook(() =>
      usePureChainSelectorSections({
        networks,
        searchKey: '',
        accountNetworkValues: {
          sol: '50',
          bnb: '9.88',
          eth: '13.17',
          arb: '1',
        },
        featuredNetworkId: 'sol',
      }),
    );

    expect(
      result.current.sections.map((section) => ({
        title: section.title,
        ids: section.data.map((network) => network.id),
      })),
    ).toEqual([
      { title: undefined, ids: ['sol'] },
      {
        title: 'network_found_assets_on_networks',
        ids: ['eth', 'bnb'],
      },
      { title: 'A', ids: ['arb'] },
      { title: 'B', ids: ['base'] },
    ]);
  });

  it('ignores a featured network that is not in the list', () => {
    const networks = [
      { id: 'arb', name: 'Arbitrum', isTestnet: false },
    ] as IServerNetwork[];

    const { result } = renderHook(() =>
      usePureChainSelectorSections({
        networks,
        searchKey: '',
        featuredNetworkId: 'sol',
      }),
    );

    expect(result.current.sections.map((section) => section.title)).toEqual([
      'A',
    ]);
  });
});
