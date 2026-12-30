/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { fireEvent, render, within } from '@testing-library/react';

import { Switch } from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorage';

import { SectionFieldItem } from './SectionFieldItem';
import { SectionPressItem } from './SectionPressItem';
import { useDevSettingsRecentItems } from './useDevSettingsRecentItems';

const mockOpen = jest.fn();
const mockChange = jest.fn();
const mockGet = jest.fn<string | undefined, unknown[]>();
const mockSet = jest.fn<void, unknown[]>();
jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    syncStorage: {
      getString: (...args: unknown[]) => mockGet(...args),
      set: (...args: unknown[]) => mockSet(...args),
    },
  },
}));
jest.mock('@onekeyhq/components', () => ({
  Switch: ({
    value,
    onChange,
    testID,
  }: {
    value?: boolean;
    onChange?: (v: boolean) => void;
    testID?: string;
  }) => (
    <input
      type="checkbox"
      data-testid={testID}
      checked={!!value}
      onChange={() => onChange?.(!value)}
    />
  ),
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({ children, title }: PropsWithChildren<{ title: string }>) => (
    <label>
      {title}
      {children}
    </label>
  ),
}));
jest.mock('./SectionPressItem', () => ({
  SectionPressItem: ({
    title,
    onPress,
    testID,
  }: {
    title: string;
    onPress?: () => void;
    testID?: string;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
      {title}
    </button>
  ),
}));
jest.mock('./SectionFieldItem', () => ({
  SectionFieldItem: ({
    title,
    onValueChange,
    children,
  }: PropsWithChildren<{
    title: string;
    onValueChange?: (value: string) => void;
  }>) => (
    <button type="button" onClick={() => onValueChange?.('changed')}>
      {title}
      {children}
    </button>
  ),
}));

function Settings({ gallery = true, open = mockOpen, searching = false } = {}) {
  const { sections, recent } = useDevSettingsRecentItems(
    <>
      <div>
        <SectionPressItem title="Device-only info" copyable />
        <ListItem title="Custom switch">
          <Switch
            testID="custom"
            isUncontrolled
            defaultChecked={false}
            onChange={mockChange}
          />
        </ListItem>
        {gallery ? (
          <SectionPressItem title="Gallery" testID="gallery" onPress={open} />
        ) : null}
        <SectionFieldItem
          title="Phase"
          name="keylessSunsetPhaseOverride"
          onValueChange={mockChange}
        >
          <span data-testid="control" />
        </SectionFieldItem>
        {[0, 1, 2, 3, 4, 5].map((id) => (
          <SectionPressItem title={`Panel ${id}`} key={id} onPress={mockOpen} />
        ))}
      </div>
    </>,
  );
  return (
    <>
      <div data-testid="recent">{searching ? null : recent}</div>
      <div data-testid="all">{sections}</div>
    </>
  );
}

describe('Dev Mode recent items', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSet.mockReset();
    mockGet.mockReset();
  });

  it('records presses and applied changes, moves repeats to the top, and reuses the current handlers', () => {
    const view = render(<Settings />);
    const all = within(view.getByTestId('all'));
    const recent = within(view.getByTestId('recent'));
    fireEvent.click(all.getByText('Device-only info'));
    expect(mockSet).not.toHaveBeenCalled();
    fireEvent.click(all.getByText('Gallery'));
    fireEvent.click(all.getByText('Phase'));
    expect(mockChange).toHaveBeenCalledWith('changed');
    expect(
      recent.getAllByRole('button').map((item) => item.textContent),
    ).toEqual(['Phase', 'Gallery']);
    expect(view.getAllByTestId('gallery')).toHaveLength(1);
    const nextOpen = jest.fn();
    view.rerender(<Settings open={nextOpen} />);
    fireEvent.click(recent.getByText('Gallery'));
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(nextOpen).toHaveBeenCalledTimes(1);
    expect(
      recent.getAllByRole('button').map((item) => item.textContent),
    ).toEqual(['Gallery', 'Phase']);
    expect(all.getByText('Gallery')).toBeTruthy();
    expect(mockSet).toHaveBeenLastCalledWith(
      EAppSyncStorageKeys.onekey_dev_settings_recent_items,
      expect.any(String),
    );
    const raw = String(mockSet.mock.calls.at(-1)?.[1]);
    expect(raw).not.toContain('changed');
    expect(raw).not.toContain('Device-only info');
    view.unmount();
    mockGet.mockReturnValue(raw);
    const restored = render(<Settings gallery={false} />);
    const top = within(restored.getByTestId('recent'));
    expect(top.queryByText('Gallery')).toBeNull();
    expect(top.getByText('Phase')).toBeTruthy();
    expect(mockChange).toHaveBeenCalledTimes(1);
  });

  it('records actions while searching and keeps only five unique entries across visits', () => {
    mockGet.mockReturnValue('{invalid');
    const view = render(<Settings searching />);
    for (let i = 0; i < 6; i += 1)
      fireEvent.click(view.getByText(`Panel ${i}`));
    expect(view.getByTestId('recent').children).toHaveLength(0);
    view.rerender(<Settings />);
    expect(
      within(view.getByTestId('recent'))
        .getAllByRole('button')
        .map((item) => item.textContent),
    ).toEqual(['Panel 5', 'Panel 4', 'Panel 3', 'Panel 2', 'Panel 1']);
    expect(mockOpen).toHaveBeenCalledTimes(6);
  });

  it('keeps a custom switch in sync with its shortcut and preserves the original test ID', () => {
    const view = render(<Settings />);
    const original = () => view.getByTestId('custom') as HTMLInputElement;
    const recent = () =>
      view.getByTestId('dev-settings-recent-custom') as HTMLInputElement;
    fireEvent.click(original());
    expect(original().checked).toBe(true);
    expect(recent().checked).toBe(true);
    fireEvent.click(recent());
    expect(original().checked).toBe(false);
    expect(recent().checked).toBe(false);
    expect(mockChange.mock.calls).toEqual([[true], [false]]);
  });

  it('leaves the action usable even if local storage is unavailable', () => {
    mockGet.mockImplementation(() => {
      throw new OneKeyLocalError('unavailable');
    });
    mockSet.mockImplementation(() => {
      throw new OneKeyLocalError('unavailable');
    });
    const view = render(<Settings />);
    fireEvent.click(view.getByText('Gallery'));
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(
      within(view.getByTestId('recent')).getByText('Gallery'),
    ).toBeTruthy();
  });
});
