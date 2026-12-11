import { act, render } from '@testing-library/react-native';

import type { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import {
  HistoryFilterHandOverProvider,
  HistoryFilterProvider,
  useHistoryFilterConditions,
  useHistoryFilterOwner,
} from './HistoryFilterContext';

import type { IHistoryFilterOwner } from './HistoryFilterContext';
import type { IHistoryFilterCategory } from './types';

// Only the defaults are needed; the real module loads the history row code.
jest.mock('./historyFilterUtils', () => ({
  defaultHistoryFilterConditions: {
    category: 'all',
    tokenKey: undefined,
    range: undefined,
    search: '',
  },
}));

// The enum's values; importing it would load the whole shared types index.
const homeScene = 'home' as EAccountSelectorSceneName;
const urlAccountScene = 'homeUrlAccount' as EAccountSelectorSceneName;

const owners: Record<string, IHistoryFilterOwner> = {};
const pickers: Record<string, (category: IHistoryFilterCategory) => void> = {};
let handedOverCategory = '';

function Capture({ name }: { name: string }) {
  const owner = useHistoryFilterOwner();
  const filter = useHistoryFilterConditions();
  if (owner) owners[name] = owner;
  if (filter) {
    pickers[name] = (category) => filter.setConditions({ category });
  }
  return null;
}

function HandedOverCategory() {
  const filter = useHistoryFilterConditions();
  handedOverCategory = filter?.conditions.category ?? 'none';
  return null;
}

describe('History filter hand-over', () => {
  it('reaches the home page that opened it, whatever other home page comes and goes', () => {
    const home = render(
      <HistoryFilterProvider sceneName={homeScene}>
        <Capture name="home" />
      </HistoryFilterProvider>,
    );
    // A URL account page stacks a second home page over the first.
    const urlAccount = render(
      <HistoryFilterProvider sceneName={urlAccountScene}>
        <Capture name="urlAccount" />
      </HistoryFilterProvider>,
    );
    expect(owners.home.owner).not.toBe(owners.urlAccount.owner);
    expect(owners.urlAccount.sceneName).toBe(urlAccountScene);

    act(() => {
      pickers.home('send');
      pickers.urlAccount('receive');
    });
    render(
      <HistoryFilterHandOverProvider owner={owners.home.owner}>
        <HandedOverCategory />
      </HistoryFilterHandOverProvider>,
    );
    expect(handedOverCategory).toBe('send');

    act(() => urlAccount.unmount());
    expect(handedOverCategory).toBe('send');

    act(() => home.unmount());
    expect(handedOverCategory).toBe('none');
  });
});
