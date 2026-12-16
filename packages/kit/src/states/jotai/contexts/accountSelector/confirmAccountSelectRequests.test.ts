import { ConfirmAccountSelectRequests } from './confirmAccountSelectRequests';

describe('ConfirmAccountSelectRequests', () => {
  it('keeps only the newest request of a key latest', () => {
    const requests = new ConfirmAccountSelectRequests();
    const first = requests.begin('home__0');
    expect(first.isLatest()).toBe(true);

    const second = requests.begin('home__0');
    expect(first.isLatest()).toBe(false);
    expect(second.isLatest()).toBe(true);
  });

  it('does not let requests of another key supersede each other', () => {
    const requests = new ConfirmAccountSelectRequests();
    const home = requests.begin('home__0');
    const swap = requests.begin('swap__0');

    expect(home.isLatest()).toBe(true);
    expect(swap.isLatest()).toBe(true);
  });

  it('never makes an older request latest again once the newer one ended', () => {
    const requests = new ConfirmAccountSelectRequests();
    const first = requests.begin('home__0');
    const second = requests.begin('home__0');
    second.end('dropped');

    expect(first.isLatest()).toBe(false);
    expect(requests.begin('home__0').id).toBeGreaterThan(second.id);
  });

  it('reports no newer settled request when no newer request started', async () => {
    const requests = new ConfirmAccountSelectRequests();
    requests.begin('home__0').end('confirmed');
    const latest = requests.begin('home__0');

    await expect(latest.hasNewerSettled()).resolves.toBe(false);
  });

  it('counts a newer request that settled before the older one asked', async () => {
    const requests = new ConfirmAccountSelectRequests();
    const first = requests.begin('home__0');
    requests.begin('home__0').end('confirmed');

    await expect(first.hasNewerSettled()).resolves.toBe(true);
  });

  it.each(['confirmed', 'rejected'] as const)(
    'waits for a newer request and counts it as settled when it %s',
    async (ending) => {
      const requests = new ConfirmAccountSelectRequests();
      const first = requests.begin('home__0');
      const second = requests.begin('home__0');
      const settled = first.hasNewerSettled();
      second.end(ending);

      await expect(settled).resolves.toBe(true);
    },
  );

  it('does not count newer requests that were only dropped', async () => {
    const requests = new ConfirmAccountSelectRequests();
    const first = requests.begin('home__0');
    const second = requests.begin('home__0');
    const third = requests.begin('home__0');
    const settled = first.hasNewerSettled();
    second.end('dropped');
    third.end('dropped');

    await expect(settled).resolves.toBe(false);
  });

  it('keeps waiting for a request that started during the wait', async () => {
    const requests = new ConfirmAccountSelectRequests();
    const first = requests.begin('home__0');
    const second = requests.begin('home__0');
    const settled = first.hasNewerSettled();
    const third = requests.begin('home__0');
    second.end('dropped');
    // Let the first wait observe the dropped request before the third ends.
    await Promise.resolve();
    await Promise.resolve();
    third.end('confirmed');

    await expect(settled).resolves.toBe(true);
  });

  it.each(['confirmed', 'rejected'] as const)(
    'remembers a newer request that %s before the request in between was dropped',
    async (ending) => {
      const requests = new ConfirmAccountSelectRequests();
      const first = requests.begin('home__0');
      const second = requests.begin('home__0');
      const settled = first.hasNewerSettled();
      const third = requests.begin('home__0');
      third.end(ending);
      second.end('dropped');

      await expect(settled).resolves.toBe(true);
    },
  );

  it('forgets settled requests once nothing older is running', async () => {
    const requests = new ConfirmAccountSelectRequests();
    requests.begin('home__0').end('confirmed');
    const next = requests.begin('home__0');
    requests.begin('swap__0').end('confirmed');

    await expect(next.hasNewerSettled()).resolves.toBe(false);
  });

  it('ignores older requests and other keys', async () => {
    const requests = new ConfirmAccountSelectRequests();
    const first = requests.begin('home__0');
    const second = requests.begin('home__0');
    const swap = requests.begin('swap__0');
    first.end('confirmed');
    swap.end('confirmed');

    await expect(second.hasNewerSettled()).resolves.toBe(false);
  });
});
