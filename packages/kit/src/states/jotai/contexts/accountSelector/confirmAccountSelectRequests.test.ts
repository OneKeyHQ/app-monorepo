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
    second.end();

    expect(first.isLatest()).toBe(false);
    expect(requests.begin('home__0').id).toBeGreaterThan(second.id);
  });

  it('reports no newer save when no newer request started', async () => {
    const requests = new ConfirmAccountSelectRequests();
    const earlier = requests.begin('home__0');
    earlier.markSettled();
    earlier.end();
    const latest = requests.begin('home__0');

    await expect(latest.hasNewerSettled()).resolves.toBe(false);
  });

  it('waits for a newer request and counts its save', async () => {
    const requests = new ConfirmAccountSelectRequests();
    const first = requests.begin('home__0');
    const second = requests.begin('home__0');
    const saved = first.hasNewerSettled();
    second.markSettled();
    second.end();

    await expect(saved).resolves.toBe(true);
  });

  it('counts a newer save without waiting for that request to end', async () => {
    // The newer request saved and is then held up, or superseded and about
    // to resolve false. Its write is in storage either way.
    const requests = new ConfirmAccountSelectRequests();
    const first = requests.begin('home__0');
    requests.begin('home__0').markSettled();

    await expect(first.hasNewerSettled()).resolves.toBe(true);
  });

  it('counts a save by a request that started during the wait, while the one in between is still running', async () => {
    const requests = new ConfirmAccountSelectRequests();
    const first = requests.begin('home__0');
    requests.begin('home__0');
    const saved = first.hasNewerSettled();
    requests.begin('home__0').markSettled();

    // The second request never ends here: the wait must not depend on it.
    await expect(
      Promise.race([
        saved,
        new Promise((resolve) => {
          setTimeout(() => resolve('still waiting'), 20);
        }),
      ]),
    ).resolves.toBe(true);
  });

  it('does not count newer requests that ended without saving', async () => {
    const requests = new ConfirmAccountSelectRequests();
    const first = requests.begin('home__0');
    const second = requests.begin('home__0');
    const third = requests.begin('home__0');
    const saved = first.hasNewerSettled();
    second.end();
    third.end();

    await expect(saved).resolves.toBe(false);
  });

  it('keeps waiting for a request that started during the wait', async () => {
    const requests = new ConfirmAccountSelectRequests();
    const first = requests.begin('home__0');
    const second = requests.begin('home__0');
    const saved = first.hasNewerSettled();
    const third = requests.begin('home__0');
    second.end();
    // Let the first wait observe the ended request before the third saves.
    await Promise.resolve();
    await Promise.resolve();
    third.markSettled();
    third.end();

    await expect(saved).resolves.toBe(true);
  });

  it('remembers a newer save after that request ended, while the one in between is still running', async () => {
    const requests = new ConfirmAccountSelectRequests();
    const first = requests.begin('home__0');
    const second = requests.begin('home__0');
    const saved = first.hasNewerSettled();
    const third = requests.begin('home__0');
    third.markSettled();
    third.end();
    second.end();

    await expect(saved).resolves.toBe(true);
  });

  it('forgets saves once no request of the key is running', async () => {
    const requests = new ConfirmAccountSelectRequests();
    const earlier = requests.begin('home__0');
    earlier.markSettled();
    earlier.end();
    const next = requests.begin('home__0');
    const swap = requests.begin('swap__0');
    swap.markSettled();
    swap.end();

    await expect(next.hasNewerSettled()).resolves.toBe(false);
  });

  it('ignores saves of older requests and other keys', async () => {
    const requests = new ConfirmAccountSelectRequests();
    const first = requests.begin('home__0');
    const second = requests.begin('home__0');
    const swap = requests.begin('swap__0');
    first.markSettled();
    swap.markSettled();

    await expect(second.hasNewerSettled()).resolves.toBe(false);
  });
});
