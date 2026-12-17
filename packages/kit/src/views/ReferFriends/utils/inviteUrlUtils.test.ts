import {
  addUrlLineBreakHints,
  formatInviteUrlForDisplay,
  splitInviteUrlAtCode,
} from './inviteUrlUtils';

describe('addUrlLineBreakHints', () => {
  // OK-68808: a long code pushed the link out of the copy-link popover.
  it('lets a long invite link wrap after each slash without changing its text', () => {
    const code = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ012345';
    const display = formatInviteUrlForDisplay(
      `https://app.onekeytest.com/r/${code}/app/perps`,
    );
    const hinted = addUrlLineBreakHints(display);

    expect(hinted.split('\u200B')).toEqual([
      'app.onekeytest.com/',
      'r/',
      `${code}/`,
      'app/',
      'perps',
    ]);
    expect(hinted.replace(/\u200B/g, '')).toBe(display);
  });
});

describe('splitInviteUrlAtCode', () => {
  // OK-68820: the end of a long code was cut off in the invite link field.
  it('splits before the code so the code stays whole', () => {
    expect(
      splitInviteUrlAtCode('onekey.so/r/OneKeyPartner01', 'OneKeyPartner01'),
    ).toEqual({ head: 'onekey.so/r/', tail: 'OneKeyPartner01' });
  });

  it('keeps a page after the code with the code', () => {
    expect(splitInviteUrlAtCode('onekey.so/r/ABC/app/perps', 'ABC')).toEqual({
      head: 'onekey.so/r/',
      tail: 'ABC/app/perps',
    });
  });

  it('matches the code as a whole path segment only', () => {
    expect(splitInviteUrlAtCode('onekey.so/r/a/app/perps', 'a')).toEqual({
      head: 'onekey.so/r/',
      tail: 'a/app/perps',
    });
    expect(splitInviteUrlAtCode('onekey.so/r/ABC123', 'ABC')).toEqual({
      head: 'onekey.so/r/ABC123',
      tail: '',
    });
  });

  it('leaves the whole link as the head when the code is not in it', () => {
    expect(splitInviteUrlAtCode('onekey.so/r/ABC', 'XYZ')).toEqual({
      head: 'onekey.so/r/ABC',
      tail: '',
    });
    expect(splitInviteUrlAtCode('onekey.so/r/ABC', '')).toEqual({
      head: 'onekey.so/r/ABC',
      tail: '',
    });
  });
});
