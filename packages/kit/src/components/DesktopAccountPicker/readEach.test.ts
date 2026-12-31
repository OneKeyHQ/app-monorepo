import { readEach } from './readEach';

describe('readEach', () => {
  it('keeps the others when one cannot be read', async () => {
    const read = async ({ id }: { id: string }) => {
      if (id === 'broken') return Promise.reject(new TypeError());
      return { data: `of ${id}` };
    };
    expect(
      await readEach([{ id: 'a' }, { id: 'broken' }, { id: 'b' }], read),
    ).toEqual([
      { id: 'a', data: 'of a' },
      { id: 'broken' },
      { id: 'b', data: 'of b' },
    ]);
  });
});
