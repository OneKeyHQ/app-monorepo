import type { LayoutChangeEvent } from 'react-native';

// The width an element is laid out at, on the web. Its rect, and the layout event Tamagui reads from that rect, carry
// the transforms of what it is in: a desktop modal eases in past its own size and is scaled down while another modal
// covers it, so a width read then and put back into the layout moves what is laid out by it once the modal settles.
// The computed width is the layout's own, to the fraction of a pixel a line of words needs to stay whole.
export function readLaidOutWidth(node: HTMLElement) {
  const width = parseFloat(getComputedStyle(node).width);
  return Number.isFinite(width) ? width : node.offsetWidth;
}

// A layout event's width: the element's own on the web, the event's where the platform reports no transform in it.
export function getLaidOutWidth(
  event: LayoutChangeEvent,
  node: HTMLElement | null | undefined,
) {
  return node ? readLaidOutWidth(node) : event.nativeEvent.layout.width;
}
