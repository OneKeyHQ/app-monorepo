import { EIntercomRoutes } from '@onekeyhq/shared/src/routes/intercom';

import {
  closeSupportPanel,
  getSupportPanel,
  isSupportPanelOpen,
  openSupportPanel,
  removeSupportPanel,
  subscribeToSupportPanel,
} from './supportPanel';

const home = (userId: string | null = 'A') => ({
  screen: EIntercomRoutes.Home,
  params: { userId },
});
const conversation = (conversationId: string) => ({
  screen: EIntercomRoutes.Conversation,
  params: { userId: 'A', conversationId },
});

const listener = jest.fn();
let unsubscribe: () => void;
beforeEach(() => {
  listener.mockClear();
  unsubscribe = subscribeToSupportPanel(listener);
});
afterEach(() => {
  unsubscribe();
  closeSupportPanel();
  removeSupportPanel(getSupportPanel()?.id ?? 0);
});

it('goes to what is asked for next in the panel that is open', () => {
  openSupportPanel(home());
  const first = getSupportPanel();
  expect(first).toMatchObject({ open: true, request: home() });
  openSupportPanel(conversation('7'));
  expect(getSupportPanel()).toEqual({
    id: first?.id,
    open: true,
    request: conversation('7'),
  });
  expect(listener).toHaveBeenCalledTimes(2);
});

it('starts anew for another user', () => {
  openSupportPanel(home('A'));
  const first = getSupportPanel();
  openSupportPanel(home('B'));
  expect(getSupportPanel()?.id).not.toBe(first?.id);
  openSupportPanel(home(null));
  expect(getSupportPanel()?.request).toEqual(home(null));
});

it('is closed at once and gone after its exit', () => {
  openSupportPanel(home());
  const id = getSupportPanel()?.id ?? 0;
  // The exit belongs to a panel that was closed.
  removeSupportPanel(id);
  expect(isSupportPanelOpen()).toBe(true);
  closeSupportPanel();
  expect(isSupportPanelOpen()).toBe(false);
  expect(getSupportPanel()).toMatchObject({ id, open: false });
  listener.mockClear();
  closeSupportPanel();
  expect(listener).not.toHaveBeenCalled();
  removeSupportPanel(id);
  expect(getSupportPanel()).toBeUndefined();
});

it('is not removed by the exit of the panel before it', () => {
  openSupportPanel(home());
  const id = getSupportPanel()?.id ?? 0;
  closeSupportPanel();
  openSupportPanel(home());
  expect(getSupportPanel()?.id).not.toBe(id);
  removeSupportPanel(id);
  expect(isSupportPanelOpen()).toBe(true);
});
