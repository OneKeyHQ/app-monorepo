import {
  addUrlLineBreakHints,
  formatInviteUrlForDisplay,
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
