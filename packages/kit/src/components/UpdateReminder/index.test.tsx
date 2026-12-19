/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { UpdateReminder } from '.';

import { render } from '@testing-library/react';

import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';

let mockDesktop = true;
let mockFileType = EUpdateFileType.appShell;
let mockIsNeedUpdate = true;
let mockUpdateData: IAppUpdateInfo = {
  latestVersion: '6.9.0',
  updateAt: 0,
  status: EAppUpdateStatus.notify,
  updateStrategy: EUpdateStrategy.manual,
  downloadUrl: 'https://cdn.onekey.so/OneKey-6.9.0.dmg',
};

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
}));

jest.mock('@onekeyhq/components', () => ({
  Button: ({ children }: { children?: ReactNode }) => (
    <button>{children}</button>
  ),
  Icon: () => null,
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  XStack: ({ children }: { children?: ReactNode }) => (
    <div data-testid="update-reminder-bar">{children}</div>
  ),
  usePopoverContext: () => ({ closePopover: jest.fn() }),
  useTooltipContext: () => ({ closeTooltip: jest.fn() }),
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isWeb: false,
    get isDesktop() {
      return mockDesktop;
    },
  },
}));

jest.mock('@onekeyhq/shared/src/appUpdate', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/shared/src/appUpdate')
  >('@onekeyhq/shared/src/appUpdate');
  return {
    ...actual,
    getUpdateFileType: () => mockFileType,
  };
});

jest.mock('@onekeyhq/shared/src/modules3rdParty/auto-update', () => ({
  useDownloadProgress: () => 50,
}));

jest.mock('../AppUpdate', () => {
  const strategy = jest.requireActual<
    typeof import('../AppUpdate/updateStrategy')
  >('../AppUpdate/updateStrategy');
  return {
    ...strategy,
    useAppUpdateInfo: () => ({
      isNeedUpdate: mockIsNeedUpdate,
      data: mockUpdateData,
      onUpdateActionDirect: jest.fn(),
    }),
  };
});

beforeEach(() => {
  mockDesktop = true;
  mockFileType = EUpdateFileType.appShell;
  mockIsNeedUpdate = true;
  mockUpdateData = {
    latestVersion: '6.9.0',
    updateAt: 0,
    status: EAppUpdateStatus.notify,
    updateStrategy: EUpdateStrategy.manual,
    downloadUrl: 'https://cdn.onekey.so/OneKey-6.9.0.dmg',
  };
});

describe('UpdateReminder desktop capsule deduplication (change #5)', () => {
  it('hides reminder bar for desktop capsule-managed manual appShell update', () => {
    const { container } = render(<UpdateReminder />);
    expect(container.firstChild).toBeNull();
  });

  it('hides reminder bar for desktop capsule-managed silent ready appShell update', () => {
    mockUpdateData = {
      ...mockUpdateData,
      status: EAppUpdateStatus.ready,
      updateStrategy: EUpdateStrategy.silent,
    };
    const { container } = render(<UpdateReminder />);
    expect(container.firstChild).toBeNull();
  });

  it('renders reminder bar for desktop store appShell update', () => {
    mockUpdateData = {
      ...mockUpdateData,
      storeUrl: 'https://apps.apple.com/app/onekey',
    };
    const { getByRole } = render(<UpdateReminder />);
    expect(getByRole('button')).toBeTruthy();
  });

  it('renders reminder bar for desktop manualInstall appShell update', () => {
    mockUpdateData = {
      ...mockUpdateData,
      status: EAppUpdateStatus.manualInstall,
    };
    const { getByRole } = render(<UpdateReminder />);
    expect(getByRole('button')).toBeTruthy();
  });

  it('renders reminder bar for mobile optional appShell update', () => {
    mockDesktop = false;
    const { getByRole } = render(<UpdateReminder />);
    expect(getByRole('button')).toBeTruthy();
  });
});
