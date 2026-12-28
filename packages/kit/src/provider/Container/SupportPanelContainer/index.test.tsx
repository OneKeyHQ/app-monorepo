/** @jest-environment jsdom */

import { SupportPanelContainer } from '.';

import { act, render, screen } from '@testing-library/react';

import {
  closeSupportPanel,
  getSupportPanel,
  openSupportPanel,
  removeSupportPanel,
} from '@onekeyhq/kit/src/views/Intercom/client/supportPanel';
import { EIntercomRoutes } from '@onekeyhq/shared/src/routes/intercom';

const mockPanelLoaded = jest.fn();
const mockOpenFailed = jest.fn<void, [unknown]>();
let mockPanelError: Error | undefined;

jest.mock('@onekeyhq/kit/src/views/Intercom/components/SupportPanel', () => {
  mockPanelLoaded();
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  function SupportPanel({
    panel,
    ownsKey,
  }: {
    panel: { id: number };
    ownsKey: { current?: (event: KeyboardEvent) => boolean };
  }) {
    if (mockPanelError) throw mockPanelError;
    useEffect(() => {
      ownsKey.current = ({ target }) =>
        target instanceof Element && !!target.closest('[data-testid="panel"]');
      return () => {
        ownsKey.current = undefined;
      };
    }, [ownsKey]);
    return (
      <div data-testid="panel" data-id={panel.id}>
        <input data-testid="message" />
      </div>
    );
  }
  return { SupportPanel };
});
jest.mock('@onekeyhq/kit/src/components/ErrorBoundary', () => {
  const { Component } = jest.requireActual<typeof import('react')>('react');
  class ErrorBoundarySimple extends Component<{
    children: React.ReactNode;
    onError: (error: Error) => void;
  }> {
    override state = { failed: false };

    static getDerivedStateFromError() {
      return { failed: true };
    }

    override componentDidCatch(error: Error) {
      this.props.onError(error);
    }

    override render() {
      return this.state.failed ? null : this.props.children;
    }
  }
  return { ErrorBoundarySimple };
});
jest.mock('@onekeyhq/shared/src/modules3rdParty/intercom/openFailure', () => ({
  notifyIntercomOpenFailed: (error: unknown) => {
    mockOpenFailed(error);
  },
}));

const open = () =>
  act(async () => {
    openSupportPanel({
      screen: EIntercomRoutes.Home,
      params: { userId: null },
    });
  });

beforeEach(() => {
  mockPanelError = undefined;
  mockOpenFailed.mockClear();
});
afterEach(() => {
  closeSupportPanel();
  removeSupportPanel(getSupportPanel()?.id ?? 0);
});

it('loads the panel when support opens for the first time', async () => {
  render(<SupportPanelContainer />);
  expect(mockPanelLoaded).not.toHaveBeenCalled();
  await open();
  expect(await screen.findByTestId('panel')).toBeTruthy();
  expect(mockPanelLoaded).toHaveBeenCalledTimes(1);
  // One panel, however often it is asked for.
  await open();
  expect(screen.getAllByTestId('panel')).toHaveLength(1);
});

it('says that support did not open and tries again the next time', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  render(<SupportPanelContainer />);
  mockPanelError = new Error('no connection');
  await open();
  expect(mockOpenFailed).toHaveBeenCalledWith(mockPanelError);
  expect(getSupportPanel()).toBeUndefined();
  mockPanelError = undefined;
  await open();
  expect(await screen.findByTestId('panel')).toBeTruthy();
  log.mockRestore();
});

describe('keys of the panel', () => {
  // The jest setup puts stand-ins over the window's own listener functions.
  const names = ['addEventListener', 'removeEventListener'] as const;
  const standIns = names.map((name) =>
    Object.getOwnPropertyDescriptor(globalThis, name),
  );
  beforeAll(() => {
    names.forEach((name) => {
      Object.defineProperty(globalThis, name, {
        value: EventTarget.prototype[name].bind(globalThis),
        configurable: true,
        writable: true,
      });
    });
  });
  afterAll(() => {
    names.forEach((name, index) => {
      const standIn = standIns[index];
      if (standIn) Object.defineProperty(globalThis, name, standIn);
      else Reflect.deleteProperty(globalThis, name);
    });
  });

  // As the app has them: on the window and the document, for the capture phase.
  const seen: string[] = [];
  const note = (event: Event) => {
    seen.push(`${event.type} ${(event as KeyboardEvent).key}`);
  };
  const types = ['keydown', 'keypress', 'keyup'];
  const targets = () => [globalThis, document];
  let page: HTMLInputElement;
  let message: HTMLElement;
  beforeEach(async () => {
    seen.length = 0;
    page = document.createElement('input');
    document.body.append(page);
    render(<SupportPanelContainer />);
    types.forEach((type) =>
      targets().forEach((target) => target.addEventListener(type, note, true)),
    );
    await open();
    message = await screen.findByTestId('message');
  });
  afterEach(() => {
    page.remove();
    types.forEach((type) =>
      targets().forEach((target) =>
        target.removeEventListener(type, note, true),
      ),
    );
  });
  const press = (target: Element, key: string, type = 'keydown') =>
    target.dispatchEvent(
      new KeyboardEvent(type, { key, bubbles: true, cancelable: true }),
    );

  it('keeps Escape from what is behind the panel', () => {
    press(message, 'Escape');
    press(message, 'Escape', 'keyup');
    expect(seen).toEqual([]);
    // The app has its own Escape back as soon as the user is there.
    press(page, 'Escape');
    press(page, 'Escape', 'keyup');
    expect(seen).toEqual([
      'keydown Escape',
      'keydown Escape',
      'keyup Escape',
      'keyup Escape',
    ]);
  });

  it('keeps a key press whole when the focus moves in the middle of it', () => {
    press(message, 'Escape');
    press(page, 'Escape', 'keyup');
    expect(seen).toEqual([]);
    press(page, 'Escape');
    seen.length = 0;
    press(message, 'Escape', 'keyup');
    expect(seen).toEqual(['keyup Escape', 'keyup Escape']);
  });

  it('lets the message field have its text', () => {
    const typed = jest.fn();
    message.addEventListener('keydown', typed);
    press(message, 'a');
    expect(typed).toHaveBeenCalledTimes(1);
  });

  it('leaves every key to the app once the panel is gone', () => {
    act(() => {
      closeSupportPanel();
      removeSupportPanel(getSupportPanel()?.id ?? 0);
    });
    expect(screen.queryByTestId('panel')).toBeNull();
    press(document.body, 'Escape');
    expect(seen).toEqual(['keydown Escape', 'keydown Escape']);
  });
});
