import { PageScene } from './page';

const logTypes = expect.arrayContaining([
  expect.objectContaining({ type: 'server' }),
  expect.objectContaining({ type: 'local' }),
]);

describe('PageScene', () => {
  it('logs a network search without the typed text', () => {
    const scene = new PageScene();
    const emitLog = jest
      .spyOn(scene, '_emitLog')
      .mockImplementation(() => undefined);
    // Stands in for a caller that still passes the text: a function may
    // ignore its arguments, so the method is assignable to this type.
    const search: (params: { keywords: string }) => unknown =
      scene.chainListSearchPerformed.bind(scene);

    search({ keywords: 'abandon ability able about above absent' });

    expect(emitLog).toHaveBeenCalledWith(
      'chainListSearchPerformed',
      [{}],
      logTypes,
    );
  });
});
