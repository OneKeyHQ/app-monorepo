import {
  type IPerpsAllDexsAssetCtxsSyncState,
  type IPerpsAllDexsAssetCtxsUpdate,
  applyPerpsAllDexsAssetCtxsPatch,
  buildPerpsAllDexsAssetCtxsPatch,
  getPerpsAssetCtxFieldsFromAllDexsUpdate,
  reducePerpsAllDexsAssetCtxsUpdate,
} from './perpsAllDexsAssetCtxsSync';

import type {
  IPerpsAssetCtx,
  IWsAllDexsAssetCtxs,
} from '../../types/hyperliquid/sdk';

function ctx(overrides: Partial<IPerpsAssetCtx> = {}): IPerpsAssetCtx {
  return {
    funding: '0.0001',
    openInterest: '100',
    prevDayPx: '10',
    dayNtlVlm: '1000',
    premium: '0',
    oraclePx: '11',
    markPx: '11',
    midPx: '11',
    impactPxs: ['10.9', '11.1'],
    dayBaseVlm: '90',
    ...overrides,
  } as IPerpsAssetCtx;
}

function snapshot(
  ctxs: Array<[string, IPerpsAssetCtx[]]>,
): IWsAllDexsAssetCtxs {
  return { ctxs } as IWsAllDexsAssetCtxs;
}

describe('buildPerpsAllDexsAssetCtxsPatch', () => {
  it('carries only the fields that changed', () => {
    const prev = snapshot([
      ['', [ctx(), ctx()]],
      ['xyz', [ctx()]],
    ]);
    const next = snapshot([
      ['', [ctx(), ctx({ markPx: '12', impactPxs: ['11.9', '12.1'] })]],
      ['xyz', [ctx()]],
    ]);

    expect(buildPerpsAllDexsAssetCtxsPatch(prev, next)).toEqual([
      ['', [[1, { markPx: '12', impactPxs: ['11.9', '12.1'] }]]],
    ]);
  });

  it('returns an empty patch when nothing changed', () => {
    const prev = snapshot([['', [ctx()]]]);
    const next = snapshot([['', [ctx()]]]);

    expect(buildPerpsAllDexsAssetCtxsPatch(prev, next)).toEqual([]);
  });

  it.each([
    [
      'a dex was added',
      snapshot([
        ['', [ctx()]],
        ['xyz', [ctx()]],
      ]),
    ],
    ['a dex was renamed', snapshot([['abc', [ctx()]]])],
    ['a market was listed', snapshot([['', [ctx(), ctx()]]])],
  ])('asks for a full snapshot when %s', (_, next) => {
    const prev = snapshot([['', [ctx()]]]);

    expect(buildPerpsAllDexsAssetCtxsPatch(prev, next)).toBeUndefined();
  });

  it('asks for a full snapshot when a field disappears', () => {
    const { premium: _premium, ...withoutPremium } = ctx();
    const prev = snapshot([['', [ctx()]]]);
    const next = snapshot([['', [withoutPremium as IPerpsAssetCtx]]]);

    expect(buildPerpsAllDexsAssetCtxsPatch(prev, next)).toBeUndefined();
  });
});

describe('buildPerpsAllDexsAssetCtxsPatch field swaps', () => {
  it('asks for a full snapshot when a field is swapped for another one', () => {
    const { premium: _premium, ...withoutPremium } = ctx();
    const prev = snapshot([['', [ctx()]]]);
    const next = snapshot([
      ['', [{ ...withoutPremium, newField: '1' } as unknown as IPerpsAssetCtx]],
    ]);

    expect(buildPerpsAllDexsAssetCtxsPatch(prev, next)).toBeUndefined();
  });

  it('drops the removed field when a full snapshot replaces the state', () => {
    const { premium: _premium, ...withoutPremium } = ctx();
    const swapped = {
      ...withoutPremium,
      newField: '1',
    } as unknown as IPerpsAssetCtx;
    const state = reducePerpsAllDexsAssetCtxsUpdate(null, {
      kind: 'full',
      seq: 1,
      snapshot: snapshot([['', [ctx()]]]),
    });
    const next = reducePerpsAllDexsAssetCtxsUpdate(state ?? null, {
      kind: 'full',
      seq: 2,
      snapshot: snapshot([['', [swapped]]]),
    });

    expect(next?.snapshot.ctxs[0][1][0]).toEqual(swapped);
    expect('premium' in (next?.snapshot.ctxs[0][1][0] ?? {})).toBe(false);
  });
});

describe('applyPerpsAllDexsAssetCtxsPatch', () => {
  it('keeps unchanged dex lists and ctx objects by reference', () => {
    const base = snapshot([
      ['', [ctx(), ctx()]],
      ['xyz', [ctx()]],
    ]);
    const applied = applyPerpsAllDexsAssetCtxsPatch(base, [
      ['', [[1, { markPx: '12' }]]],
    ]);

    expect(applied?.ctxs[0][1][0]).toBe(base.ctxs[0][1][0]);
    expect(applied?.ctxs[0][1][1]).toEqual(ctx({ markPx: '12' }));
    expect(applied?.ctxs[1]).toBe(base.ctxs[1]);
    expect(base.ctxs[0][1][1].markPx).toBe('11');
  });

  it('rejects a patch for a market the base does not have', () => {
    const base = snapshot([['', [ctx()]]]);

    expect(
      applyPerpsAllDexsAssetCtxsPatch(base, [['', [[3, { markPx: '1' }]]]]),
    ).toBeUndefined();
    expect(
      applyPerpsAllDexsAssetCtxsPatch(base, [['xyz', [[0, { markPx: '1' }]]]]),
    ).toBeUndefined();
  });
});

describe('reducePerpsAllDexsAssetCtxsUpdate', () => {
  const frames = [
    snapshot([
      ['', [ctx(), ctx({ markPx: '20' })]],
      ['xyz', [ctx()]],
    ]),
    snapshot([
      ['', [ctx({ markPx: '12' }), ctx({ markPx: '20' })]],
      ['xyz', [ctx()]],
    ]),
    snapshot([
      ['', [ctx({ markPx: '12' }), ctx({ markPx: '21', funding: '0.2' })]],
      ['xyz', [ctx({ midPx: null } as Partial<IPerpsAssetCtx>)]],
    ]),
  ];

  // Mirrors what bg emits for consecutive pushes.
  function toUpdates(): IPerpsAllDexsAssetCtxsUpdate[] {
    return frames.map((frame, i) => {
      const patch =
        i > 0 ? buildPerpsAllDexsAssetCtxsPatch(frames[i - 1], frame) : null;
      return patch
        ? { kind: 'patch', seq: i + 1, baseSeq: i, patch }
        : { kind: 'full', seq: i + 1, snapshot: frame };
    });
  }

  it('rebuilds every pushed snapshot from one full and later patches', () => {
    let state: IPerpsAllDexsAssetCtxsSyncState | null = null;
    toUpdates().forEach((update, i) => {
      state = reducePerpsAllDexsAssetCtxsUpdate(state, update) ?? null;
      expect(state?.snapshot).toEqual(frames[i]);
    });
  });

  it('rejects a patch that does not follow the held snapshot', () => {
    const [full, , secondPatch] = toUpdates();
    const state = reducePerpsAllDexsAssetCtxsUpdate(null, full);

    expect(
      reducePerpsAllDexsAssetCtxsUpdate(null, secondPatch),
    ).toBeUndefined();
    expect(
      reducePerpsAllDexsAssetCtxsUpdate(state ?? null, secondPatch),
    ).toBeUndefined();
  });

  it('keeps unchanged ctxs by reference when a full snapshot replaces the state', () => {
    const state = reducePerpsAllDexsAssetCtxsUpdate(null, {
      kind: 'full',
      seq: 1,
      snapshot: frames[0],
    });
    const next = reducePerpsAllDexsAssetCtxsUpdate(state ?? null, {
      kind: 'full',
      seq: 2,
      snapshot: frames[1],
    });

    expect(next?.seq).toBe(2);
    expect(next?.snapshot).toEqual(frames[1]);
    expect(next?.snapshot.ctxs[0][1][1]).toBe(frames[0].ctxs[0][1][1]);
    expect(next?.snapshot.ctxs[1]).toBe(frames[0].ctxs[1]);
  });
});

describe('getPerpsAssetCtxFieldsFromAllDexsUpdate', () => {
  it('reads a market from a full snapshot, treating perps as the main dex', () => {
    const update: IPerpsAllDexsAssetCtxsUpdate = {
      kind: 'full',
      seq: 1,
      snapshot: snapshot([['perps', [ctx({ midPx: '5' })]]]),
    };

    expect(getPerpsAssetCtxFieldsFromAllDexsUpdate(update, '', 0)?.midPx).toBe(
      '5',
    );
  });

  it('reads only the changed fields from a patch', () => {
    const update: IPerpsAllDexsAssetCtxsUpdate = {
      kind: 'patch',
      seq: 2,
      baseSeq: 1,
      patch: [['xyz', [[2, { midPx: '7' }]]]],
    };

    expect(getPerpsAssetCtxFieldsFromAllDexsUpdate(update, 'xyz', 2)).toEqual({
      midPx: '7',
    });
    expect(
      getPerpsAssetCtxFieldsFromAllDexsUpdate(update, 'xyz', 1),
    ).toBeUndefined();
    expect(
      getPerpsAssetCtxFieldsFromAllDexsUpdate(update, '', 2),
    ).toBeUndefined();
  });
});
