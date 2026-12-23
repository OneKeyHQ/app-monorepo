/** @jest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';

import { PerpTips } from './PerpTips';

type IBanner = { id: string; title: string; canClose?: boolean };
type IConfig = {
  perpConfigCommon: {
    perpBannerConfig?: IBanner;
    perpBannerClosedIds?: string[];
  };
};

let mockIsFocused = false;
let mockConfig: IConfig = { perpConfigCommon: {} };
const mockSetConfig = jest.fn((update: (prev: IConfig) => IConfig) => {
  mockConfig = update(mockConfig);
});

jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => mockIsFocused,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  YStack: ({ children }: { children: unknown }) => children,
  Notice: ({ title, onClose }: { title: string; onClose?: () => void }) => (
    <button type="button" data-testid="banner" onClick={onClose}>
      {title}
    </button>
  ),
}));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCommonConfigPersistAtom: () => [mockConfig, mockSetConfig],
}));
jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    getRuntimeEnvironmentSync: () => ({ profile: { kind: 'standard' } }),
  },
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));
jest.mock('../../ScanQrCode/hooks/useParseQRCodeLazy', () => ({
  __esModule: true,
  default: () => ({ parse: jest.fn() }),
}));

function setServerBanner(perpBannerConfig?: IBanner) {
  mockConfig = {
    perpConfigCommon: { ...mockConfig.perpConfigCommon, perpBannerConfig },
  };
}

describe('PerpTips', () => {
  it('keeps the banner it entered with until it is closed or left', () => {
    setServerBanner({ id: 'a', title: 'A', canClose: true });
    mockIsFocused = true;
    const { rerender } = render(<PerpTips />);

    setServerBanner({ id: 'b', title: 'B' });
    rerender(<PerpTips />);
    expect(screen.getByTestId('banner').textContent).toBe('A');

    fireEvent.click(screen.getByTestId('banner'));
    rerender(<PerpTips />);
    expect(screen.queryByTestId('banner')).toBeNull();

    mockIsFocused = false;
    rerender(<PerpTips />);
    mockIsFocused = true;
    rerender(<PerpTips />);
    expect(screen.getByTestId('banner').textContent).toBe('B');
  });
});
