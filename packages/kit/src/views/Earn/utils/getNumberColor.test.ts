import { getNumberColor } from './getNumberColor';

describe('getNumberColor', () => {
  it('gives the color to a gain only', () => {
    expect(getNumberColor('0.0053')).toBe('$textSuccess');
    expect(getNumberColor(12)).toBe('$textSuccess');
    expect(getNumberColor('1', '$textCritical')).toBe('$textCritical');
  });

  it('keeps zero, a loss and no number plain, never green', () => {
    expect(getNumberColor(0)).toBe('$text');
    expect(getNumberColor('0')).toBe('$text');
    expect(getNumberColor('-0.42')).toBe('$text');
    expect(getNumberColor(-3)).toBe('$text');
    expect(getNumberColor('not a number')).toBe('$text');
  });
});
