import { CommonActions, StackActions } from '@react-navigation/native';
import { StackRouter } from '@react-navigation/routers';

import { ERootRoutes } from '@onekeyhq/shared/src/routes/root';

import { getConfirmSheetLeaveAction } from './confirmSheetLeave';

import type { NavigationState } from '@react-navigation/native';

const router = StackRouter({});
const routeNames = ['Main', 'Modal', 'ConfirmSheet'];
const options = {
  routeNames,
  routeParamList: {},
  routeGetIdList: {},
};

function buildState(names: string[]): NavigationState {
  return {
    stale: false,
    type: 'stack',
    key: 'root',
    index: names.length - 1,
    routeNames,
    preloadedRoutes: [],
    routes: names.map((name, index) => ({ key: `${name}-${index}`, name })),
  } as NavigationState;
}

function apply(state: NavigationState, action: ReturnType<typeof getAction>) {
  if (!action) {
    return state;
  }
  return (
    (router.getStateForAction(
      state as Parameters<typeof router.getStateForAction>[0],
      action as Parameters<typeof router.getStateForAction>[1],
      options,
    ) as NavigationState | null) ?? state
  );
}

function getAction(
  state: NavigationState,
  routeKey: string,
  laterBacks?: number,
) {
  return getConfirmSheetLeaveAction({
    state,
    routeKey,
    // What a page in the sheet dispatches to go back: it names neither the sheet's route nor its navigator.
    action: { ...CommonActions.goBack(), source: 'TxConfirm-in-sheet' },
    laterBacks,
  });
}

describe('getConfirmSheetLeaveAction', () => {
  it('takes the page under the sheet too when a second step back came while it slid down (speed up from the details)', () => {
    // Sent: the details under the sheet close themselves, then the sheet's own page does. The first step back is held
    // for the slide; the second was for the details.
    const state = buildState(['Main', 'Modal', 'ConfirmSheet']);
    const next = apply(state, getAction(state, 'ConfirmSheet-2', 1));
    expect(next.routes.map((route) => route.name)).toEqual(['Main']);
  });

  it('never takes the first route, however many steps back came', () => {
    const state = buildState(['Main', 'ConfirmSheet']);
    const next = apply(state, getAction(state, 'ConfirmSheet-1', 3));
    expect(next.routes.map((route) => route.name)).toEqual(['Main']);
  });

  it('removes only itself when another sheet opened over it, whatever came while it slid down', () => {
    const state = buildState(['Main', 'ConfirmSheet', 'ConfirmSheet']);
    const next = apply(state, getAction(state, 'ConfirmSheet-1', 1));
    expect(next.routes.map((route) => route.key)).toEqual([
      'Main-0',
      'ConfirmSheet-2',
    ]);
  });

  it('removes the sheet when it is still on top', () => {
    const state = buildState(['Main', 'Modal', 'ConfirmSheet']);
    const next = apply(state, getAction(state, 'ConfirmSheet-2'));
    expect(next.routes.map((route) => route.name)).toEqual(['Main', 'Modal']);
  });

  it('leaves the modal alone when the sheet was already dropped (Starknet deployment confirm)', () => {
    // The deployment's confirm opened in the form's modal while the sheet slid down: the modal took the focus and the
    // stack dropped the sheet. Replaying the sheet's own go back would now close the modal.
    const state = buildState(['Main', 'Modal']);
    const action = getAction(state, 'ConfirmSheet-2');
    expect(action).toBeUndefined();
    expect(apply(state, action).routes.map((route) => route.name)).toEqual([
      'Main',
      'Modal',
    ]);
  });

  it('removes only its own route when another sheet opened over it meanwhile', () => {
    const state = buildState(['Main', 'Modal', 'ConfirmSheet', 'ConfirmSheet']);
    const next = apply(state, getAction(state, 'ConfirmSheet-2'));
    expect(next.routes.map((route) => route.key)).toEqual([
      'Main-0',
      'Modal-1',
      'ConfirmSheet-3',
    ]);
  });

  it('targets a single pop the same way', () => {
    const state = buildState(['Main', 'Modal', 'ConfirmSheet', 'ConfirmSheet']);
    const action = getConfirmSheetLeaveAction({
      state,
      routeKey: 'ConfirmSheet-2',
      action: StackActions.pop(),
    });
    expect(apply(state, action).routes.map((route) => route.key)).toEqual([
      'Main-0',
      'Modal-1',
      'ConfirmSheet-3',
    ]);
  });

  it('keeps a new request on top when the sheet and its form finish closing', () => {
    const initialState = buildState([
      'Main',
      ERootRoutes.Modal,
      'ConfirmSheet',
    ]);
    const reset = CommonActions.reset({
      ...initialState,
      index: 0,
      routes: [initialState.routes[0]],
    });
    const state = buildState([
      'Main',
      ERootRoutes.Modal,
      'ConfirmSheet',
      'ConfirmSheet',
    ]);
    const action = getConfirmSheetLeaveAction({
      initialState,
      state,
      routeKey: 'ConfirmSheet-2',
      action: reset,
    });
    const next = apply(state, action);
    expect(next.routes.map((route) => route.key)).toEqual([
      'Main-0',
      'ConfirmSheet-3',
    ]);
    expect(next.index).toBe(1);
  });

  it('replays any other action as it was dispatched', () => {
    const state = buildState(['Main', 'Modal', 'ConfirmSheet']);
    const reset = CommonActions.reset({
      index: 0,
      routes: [{ name: 'Main' }],
    });
    expect(
      getConfirmSheetLeaveAction({
        state,
        routeKey: 'ConfirmSheet-2',
        action: reset,
      }),
    ).toBe(reset);
  });
});
