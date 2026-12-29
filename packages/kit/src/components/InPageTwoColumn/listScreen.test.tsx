/** @jest-environment jsdom */

import { render, screen } from '@testing-library/react';

import { createListScreen, getListScreenOptions } from './listScreen';

let mockIsTablet = true;
jest.mock('@onekeyhq/components', () => ({
  isNativeTablet: () => mockIsTablet,
}));

const Page = ({ name }: { name?: string }) => <span>page {name}</span>;
const TabletPage = () => <span>tablet page</span>;

describe('a list page that a tablet draws below its screen', () => {
  beforeEach(() => {
    mockIsTablet = true;
  });

  it('leaves the screen empty and see-through on a tablet', () => {
    const { container } = render(
      // eslint-disable-next-line react/no-children-prop
      <>
        {[createListScreen(Page)].map((Screen) => (
          <Screen key="a" />
        ))}
      </>,
    );
    expect(container.textContent).toBe('');
    expect(getListScreenOptions()).toEqual({
      animation: 'none',
      headerShown: false,
      contentStyle: { backgroundColor: 'transparent' },
    });
  });

  it('can put something else in the screen of a tablet', () => {
    const Screen = createListScreen(Page, TabletPage);
    render(<Screen />);
    expect(screen.getByText('tablet page')).toBeTruthy();
  });

  // Android cannot tell a foldable yet while the routes load.
  it('asks for the device when it renders, not when it is created', () => {
    const Screen = createListScreen(Page);
    mockIsTablet = false;
    render(<Screen name="home" />);
    expect(screen.getByText('page home')).toBeTruthy();
    expect(getListScreenOptions()).toEqual({});
  });
});
