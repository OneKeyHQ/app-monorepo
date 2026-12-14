/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { render, screen } from '@testing-library/react';

import type {
  IMarketWidgetAsset,
  IMarketWidgetEditorState,
  IMarketWidgetKind,
} from '@onekeyhq/shared/src/modules/MarketWidget/types';

import { MarketWidgetEditor } from './MarketWidgetEditor';

const btc: IMarketWidgetAsset = {
  kind: 'asset',
  assetId: 'btc',
  symbol: 'BTC',
  name: 'Bitcoin',
};
const eth: IMarketWidgetAsset = {
  kind: 'asset',
  assetId: 'eth',
  symbol: 'ETH',
  name: 'Ethereum',
};
const sol: IMarketWidgetAsset = {
  kind: 'asset',
  assetId: 'sol',
  symbol: 'SOL',
  name: 'Solana',
};

let mockRouteParams: {
  profileId?: string;
  kind?: IMarketWidgetKind;
  editorSession?: string;
} = { kind: 'single' };
let mockIsNativeIOS = true;
let mockEditorState: IMarketWidgetEditorState | undefined;

jest.mock('@react-navigation/native', () => ({
  useNavigationState: (selector: (state: { index: number }) => unknown) =>
    selector({ index: 0 }),
  usePreventRemove: jest.fn(),
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
    formatNumber: (value: number) => String(value),
  }),
}));

jest.mock('react-native', () => ({
  SectionList: () => null,
}));

jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Empty: () => null,
    HeaderIconButton: () => null,
    Notice: ({
      testID,
      type,
      title,
    }: {
      testID?: string;
      type: string;
      title?: string;
    }) => (
      <div data-testid={testID} data-type={type}>
        {title}
      </div>
    ),
    Page: Object.assign(Container, {
      Header: () => null,
      Body: Container,
      Footer: ({
        confirmButtonProps,
      }: {
        confirmButtonProps?: { testID?: string; disabled?: boolean };
      }) => (
        <button
          type="button"
          data-testid={confirmButtonProps?.testID}
          disabled={confirmButtonProps?.disabled}
        >
          save
        </button>
      ),
    }),
    ScrollView: Container,
    SearchBar: () => null,
    SegmentControl: () => null,
    SizableText: Container,
    Toast: { success: jest.fn(), error: jest.fn() },
    YStack: Container,
    glassBarItem: (item: unknown) => item,
  };
});

jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({ testID, title }: { testID?: string; title?: string }) => (
    <div data-testid={testID}>{title}</div>
  ),
}));

jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pop: jest.fn() }),
}));

jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({ params: mockRouteParams }),
}));

jest.mock('@onekeyhq/shared/src/modules/MarketWidget', () => ({
  __esModule: true,
  default: {
    supportsAssetSearch: () => true,
    finishEditing: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('@onekeyhq/shared/src/modules/MarketWidget/diagnostics', () => ({
  logMarketWidgetEvent: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isNativeIOS() {
      return mockIsNativeIOS;
    },
    isNativeIOS26Plus: false,
  },
}));

jest.mock('./MarketWidgetStateView', () => ({
  MarketWidgetStateView: () => null,
}));

jest.mock('./useMarketWidgetEditorState', () => ({
  useMarketWidgetEditorState: () => ({
    editorSession: 'native-session',
    cancelDraft: jest.fn(),
    retainDraft: jest.fn().mockResolvedValue(true),
    state: mockEditorState,
    unavailable: false,
    isLoading: false,
    hasError: false,
    privacyMasked: false,
    isSearching: false,
    searchError: false,
    searchQuery: undefined,
    searchAssets: jest.fn(),
    cancelSearch: jest.fn(),
    refresh: jest.fn(),
    isActive: () => true,
    isMounted: () => true,
    getLifecycleToken: () => 1,
    isLifecycleCurrent: () => true,
  }),
}));

jest.mock('./useMarketWidgetProfileSave', () => ({
  useMarketWidgetProfileSave: () => ({
    isSaving: false,
    save: jest.fn(),
  }),
}));

function buildEditorState(
  overrides: Partial<IMarketWidgetEditorState> = {},
): IMarketWidgetEditorState {
  return {
    profiles: [],
    settings: [
      {
        id: '00000000-0000-4000-8000-000000000001',
        kind: 'single',
        name: 'Single coin',
        source: 'hot',
        asset: btc,
        assets: [btc],
      },
      {
        id: '00000000-0000-4000-8000-000000000002',
        kind: 'list',
        name: 'Market list',
        source: 'hot',
        assets: [btc, eth, sol],
      },
    ],
    watchlist: [],
    hot: [btc, eth, sol],
    privacyMasked: false,
    ...overrides,
  };
}

describe('MarketWidgetEditor binding hint notice', () => {
  beforeEach(() => {
    mockIsNativeIOS = true;
    mockRouteParams = { kind: 'single' };
    mockEditorState = buildEditorState();
  });

  it('does not show the binding hint when only one unbound widget of the same kind is installed', () => {
    mockEditorState = buildEditorState({
      unboundCounts: { single: 1, list: 1 },
    });
    render(<MarketWidgetEditor />);
    expect(screen.queryByTestId('market-widget-binding-hint')).toBeNull();
  });

  it('shows a non-blocking info notice when multiple unbound widgets of the same kind exist on iOS', () => {
    mockEditorState = buildEditorState({
      unboundCounts: { single: 2, list: 1 },
    });
    render(<MarketWidgetEditor />);
    const notice = screen.getByTestId('market-widget-binding-hint');
    expect(notice.getAttribute('data-type')).toBe('info');
    expect(notice.textContent).toBe('market_widget_bind__desc');
    expect(
      (screen.getByTestId('market-widget-save') as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('checks the unbound count for the active widget kind only', () => {
    mockRouteParams = { kind: 'list' };
    mockEditorState = buildEditorState({
      unboundCounts: { single: 2, list: 1 },
    });
    render(<MarketWidgetEditor />);
    expect(screen.queryByTestId('market-widget-binding-hint')).toBeNull();
  });

  it('hides the binding hint when editing an already bound widget instance', () => {
    const id = '4bdfeb88-a55d-4a91-bedb-df13acfaea39';
    mockRouteParams = { kind: 'single', profileId: id };
    mockEditorState = buildEditorState({
      settings: [
        {
          id,
          kind: 'single',
          name: 'Single coin',
          source: 'hot',
          asset: btc,
          assets: [btc],
          instanceNumber: 1,
        },
      ],
      unboundCounts: { single: 2 },
    });
    render(<MarketWidgetEditor />);
    expect(screen.queryByTestId('market-widget-binding-hint')).toBeNull();
  });

  it('hides the binding hint on non-iOS platforms', () => {
    mockIsNativeIOS = false;
    mockEditorState = buildEditorState({
      unboundCounts: { single: 2 },
    });
    render(<MarketWidgetEditor />);
    expect(screen.queryByTestId('market-widget-binding-hint')).toBeNull();
  });
});
