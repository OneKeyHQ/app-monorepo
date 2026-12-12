import { createEtherFiLegacyRevokeTask } from './etherFiLegacyRevokeTask';

it('retains the revoke identity and takes another Confirm after an attempt that failed', async () => {
  const task = createEtherFiLegacyRevokeTask({
    accountId: 'account',
    accountAddress: '0xowner',
    networkId: 'evm--1',
    vault: 'vault',
    tokenAddress: 'token',
    spenderAddress: 'spender',
  });
  expect(task.getTask().identity).toMatchObject({
    accountId: 'account',
    accountAddress: '0xowner',
    action: 'revokeLegacyApproval',
    intent: { tokenAddress: 'token', spenderAddress: 'spender', amount: '0' },
  });
  await task.run({
    prepare: async () => ({ type: 'confirm', prepared: undefined }),
    navigate: async () => undefined,
  });
  task.beginSend();
  const firstAttempt = task.getTask().steps[0].attemptId;
  // A wrong password, a device rejection or an RPC error: nothing was sent
  task.fail();
  expect(task.getTask().steps[0].status).toEqual({ type: 'awaitingUser' });
  expect(task.hasUncertainOutcome()).toBe(false);
  task.beginSend();
  expect(task.getTask().steps[0].attemptId).toBe(firstAttempt);
  expect(task.getTask().steps[0].status).toEqual({ type: 'sending' });
  expect(task.submit('0xaccepted')).toBe(true);
  expect(task.getTask().steps[0].status).toMatchObject({
    type: 'handedOff',
    txid: '0xaccepted',
  });
});

it('ends cancelled when the confirmation is closed with nothing sent', async () => {
  const task = createEtherFiLegacyRevokeTask({
    accountId: 'account',
    networkId: 'evm--1',
    tokenAddress: 'token',
    spenderAddress: 'spender',
  });
  await task.run({
    prepare: async () => ({ type: 'confirm', prepared: undefined }),
    navigate: async () => undefined,
  });
  task.beginSend();
  task.cancel();
  expect(task.getTask().steps[0].status).toEqual({ type: 'cancelled' });
  expect(task.hasUncertainOutcome()).toBe(false);
});

it('retains a broadcast reported after confirmation was cancelled', async () => {
  const task = createEtherFiLegacyRevokeTask({
    accountId: 'account',
    networkId: 'evm--1',
    tokenAddress: 'token',
    spenderAddress: 'spender',
  });
  await task.run({
    prepare: async () => ({ type: 'confirm', prepared: undefined }),
    navigate: async () => undefined,
  });
  task.cancel();
  expect(task.submit('0xaccepted')).toBe(true);
  expect(task.getTask().steps[0].status).toMatchObject({
    type: 'unknown',
    txid: '0xaccepted',
  });
});
