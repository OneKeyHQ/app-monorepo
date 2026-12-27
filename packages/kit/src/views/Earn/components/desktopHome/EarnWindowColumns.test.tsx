/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';
import { useContext } from 'react';

import { render, screen } from '@testing-library/react';

import {
  PageContext,
  usePageContext,
} from '@onekeyhq/components/src/layouts/Page/PageContext';

import {
  EarnFormActionPlacementContext,
  EarnFormFootStripContext,
} from '../../../Staking/components/EarnFormFooter';

import {
  EarnWindowFormColumn,
  EarnWindowListColumn,
} from './EarnWindowColumns';

// The tests' setup maps the components' subpaths here too
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Box = ({
    children,
    testID,
    mb,
  }: {
    children?: ReactNode;
    testID?: string;
    mb?: string;
  }) => (
    <div data-testid={testID} data-mb={mb}>
      {children}
    </div>
  );
  const MockPageContext = React.createContext({});
  return {
    BasicPageFooter: () => <i data-testid="column-footer" />,
    PageContext: MockPageContext,
    ScrollView: Box,
    YStack: Box,
    usePageContext: () => React.useContext(MockPageContext),
  };
});
jest.mock('../../../Staking/components/EarnFormFooter', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    EarnFormActionPlacementContext: React.createContext('footer'),
    EarnFormFootStripContext: React.createContext(undefined),
  };
});

const mockOpensOnPick = jest.fn<void, [unknown, string]>();
jest.mock('./useListOpensOnPick', () => ({
  useListOpensOnPick: (...args: [unknown, string]) => mockOpensOnPick(...args),
}));

const windowFooter = { current: {} };
const windowPage = {
  footerRef: windowFooter,
  isInModal: true,
} as unknown as ComponentProps<typeof PageContext.Provider>['value'];

// Any Page.Footer in the form lands at the column's foot, not at the
// window's: the list has the window's height to itself (OK-70240, OK-70465)
it('gives the form a footer of its own, the strip over its button', () => {
  const seen: { page?: ReturnType<typeof usePageContext> } = {};
  function Form() {
    seen.page = usePageContext();
    return (
      <div
        data-testid="form"
        data-placement={useContext(EarnFormActionPlacementContext)}
      >
        {useContext(EarnFormFootStripContext)}
      </div>
    );
  }
  const view = render(
    <PageContext.Provider value={windowPage}>
      <EarnWindowFormColumn strip={<i data-testid="strip" />}>
        <Form />
      </EarnWindowFormColumn>
    </PageContext.Provider>,
  );
  const form = screen.getByTestId('form');
  expect(form.dataset.placement).toBe('column');
  expect(form.contains(screen.getByTestId('strip'))).toBe(true);
  expect(
    form.compareDocumentPosition(screen.getByTestId('column-footer')) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  // The page is the window's in all but the footer, which stays one ref
  const { footerRef } = seen.page ?? {};
  expect(seen.page).toMatchObject({ isInModal: true });
  expect(footerRef).not.toBe(windowFooter);
  view.rerender(
    <PageContext.Provider value={windowPage}>
      <EarnWindowFormColumn>
        <Form />
      </EarnWindowFormColumn>
    </PageContext.Provider>,
  );
  expect(seen.page?.footerRef).toBe(footerRef);
  expect(screen.queryByTestId('strip')).toBeNull();
});

it("ends the list 12 px over the window's edge, level with the button", () => {
  render(
    <EarnWindowListColumn testID="list">
      <i data-testid="row" role="radio" aria-checked>
        Spark
      </i>
    </EarnWindowListColumn>,
  );
  const list = screen.getByTestId('list');
  expect(list.contains(screen.getByTestId('row'))).toBe(true);
  expect(list.parentElement?.dataset.mb).toBe('$3');
  // It opens on the row picked, as both windows' rows say theirs
  const [, pickSelector] = mockOpensOnPick.mock.lastCall ?? [];
  expect(list.querySelector(pickSelector ?? '')).toBe(
    screen.getByTestId('row'),
  );
});
