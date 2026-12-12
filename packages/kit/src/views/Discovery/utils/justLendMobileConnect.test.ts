// cspell:words tronlinkoutside
import { isJustLendTronLinkHandoff } from './justLendMobileConnect';

const officialPage = 'https://app.justlend.org/home';
const handoff =
  'tronlinkoutside://pull.activity?param=%7B%22action%22%3A%22open%22%7D';

describe('JustLend TronLink handoff', () => {
  it('matches the legacy handoff from the official document', () => {
    expect(
      isJustLendTronLinkHandoff({
        documentUrl: officialPage,
        navigationUrl: handoff,
      }),
    ).toBe(true);
  });

  it.each([
    '',
    'http://app.justlend.org/home',
    'https://app.justlend.org.example.com/home',
    'https://app.justlend.org:444/home',
    'https://nile.justlend.org/home',
  ])('leaves the protocol policy in place for document %s', (documentUrl) => {
    expect(
      isJustLendTronLinkHandoff({ documentUrl, navigationUrl: handoff }),
    ).toBe(false);
  });

  it.each([
    'tronlinkoutside://pull.activity',
    'tronlinkoutside://pull.activity?different=1',
    'tronlinkoutside://pull.activity.example.com?param=1',
    'tronlinkoutside://example.com?param=1',
    'https://app.justlend.org/home',
  ])(
    'leaves the protocol policy in place for navigation %s',
    (navigationUrl) => {
      expect(
        isJustLendTronLinkHandoff({ documentUrl: officialPage, navigationUrl }),
      ).toBe(false);
    },
  );
});
