import { getInPageColumnWidths } from './getInPageColumnWidths';

it('gives each column half the window, without a gap for an odd width', () => {
  expect(getInPageColumnWidths(1376)).toEqual({
    leftWidth: 688,
    rightWidth: 688,
  });
  expect(getInPageColumnWidths(1025)).toEqual({
    leftWidth: 512,
    rightWidth: 513,
  });
});
