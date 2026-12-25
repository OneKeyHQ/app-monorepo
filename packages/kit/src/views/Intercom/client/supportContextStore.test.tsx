/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import {
  clearSupportContexts,
  leaveSupportContext,
  openSupportContext,
  updateSupportContext,
  useSupportContext,
} from './supportContextStore';

const open = (status = 'Failed') =>
  openSupportContext(
    {
      key: 'buy:1',
      title: 'buyOrder',
      fields: [{ name: 'status', value: status }],
    },
    '6.9.0',
  );
const read = (id: string) =>
  renderHook(() => useSupportContext(id)).result.current;

beforeEach(clearSupportContexts);

it('keeps one card per thing, with the newest data until it goes out', () => {
  const { composeId } = open();
  const { clientId } = read(composeId) ?? {};
  updateSupportContext(composeId, { status: 'dismissed' });
  expect(open('Refunded').composeId).toBe(composeId);
  expect(read(composeId)).toMatchObject({ status: 'waiting', clientId });
  expect(read(composeId)?.text).toContain('Status: Refunded');

  updateSupportContext(composeId, { status: 'dismissed', attempted: true });
  open('Failed');
  expect(read(composeId)).toMatchObject({ status: 'failed', clientId });
  expect(read(composeId)?.text).toContain('Status: Refunded');
});

it('forgets what was never sent when its page closes', () => {
  const { composeId } = open();
  leaveSupportContext(composeId);
  expect(read(composeId)).toBeUndefined();
  expect(open().composeId).not.toBe(composeId);
});

it('leads back to the conversation that has it, whatever comes in late', () => {
  const { composeId } = open();
  updateSupportContext(composeId, { status: 'sending', attempted: true });
  leaveSupportContext(composeId);
  updateSupportContext(composeId, { status: 'sent', conversationId: '42' });
  updateSupportContext(composeId, { status: 'failed' });
  expect(open()).toEqual({ composeId, conversationId: '42' });
  expect(read(composeId)).toMatchObject({ status: 'sent', locate: true });
  // It says something else by now: a new card, and the first one stays.
  const changed = open('Refunded');
  expect(changed.composeId).not.toBe(composeId);
  expect(read(changed.composeId)?.status).toBe('waiting');
  expect(open('Refunded')).toEqual(changed);

  // Another account
  clearSupportContexts();
  expect(open().conversationId).toBeUndefined();
});
