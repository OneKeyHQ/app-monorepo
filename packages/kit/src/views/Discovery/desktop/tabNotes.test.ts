/** @jest-environment jsdom */
const KEY = '$onekey_desktop_browser_tabs';
const load = () => {
  let notes!: typeof import('./tabNotes').tabNotes;
  jest.isolateModules(() => {
    notes =
      jest.requireActual<typeof import('./tabNotes')>('./tabNotes').tabNotes;
  });
  return notes;
};

describe('tabNotes', () => {
  beforeEach(() => localStorage.clear());

  it('is there again after a restart', () => {
    load().set({ order: ['a', 'b'] });
    expect(load().get()).toMatchObject({ order: ['a', 'b'], seenAt: {} });
  });

  it('starts empty when what was saved cannot be read', () => {
    localStorage.setItem(KEY, '{not json');
    expect(load().get().order).toEqual([]);
  });

  it('tells who listens, until they stop', () => {
    const notes = load();
    const heard = jest.fn();
    const stop = notes.subscribe(heard);
    notes.set({ order: ['a'] });
    stop();
    notes.set({ order: [] });
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
