/** @jest-environment jsdom */
import { render } from '@testing-library/react';

import { SplashView } from './SplashView.desktop';

const logo = () => document.querySelector('.onekey-index-html-preload-image');

it('draws nothing, and takes the page’s logo away once the app is there', () => {
  document.documentElement.style.backgroundColor = 'black';
  const image = document.body.appendChild(document.createElement('img'));
  image.className = 'onekey-index-html-preload-image';
  const onExit = jest.fn();
  const { container, rerender } = render(
    <SplashView canDismissSplash={false} onExit={onExit} />,
  );
  expect(container.childElementCount).toBe(0);
  expect(logo()).not.toBeNull();
  expect(onExit).not.toHaveBeenCalled();

  rerender(<SplashView canDismissSplash onExit={onExit} />);
  expect(logo()).toBeNull();
  expect(document.documentElement.style.backgroundColor).toBe('');
  expect(onExit).toHaveBeenCalledTimes(1);
});
