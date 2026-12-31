// The icons the components in ui/ bring themselves, under shadcn's names, drawn with ours but for the spinner.
import type { SVGProps } from 'react';

import { Glyph } from './Glyph';

import type { IGlyph } from './glyphs';

const icon = (name: IGlyph) =>
  function ShadcnIcon({ className }: { className?: string }) {
    return <Glyph name={name} className={className} />;
  };

export const ChevronRightIcon = icon('chevronRight');
export const ChevronDownIcon = icon('chevronDown');
export const ChevronUpIcon = icon('chevronUp');
export const CheckIcon = icon('check');
export const SearchIcon = icon('search');
export const XIcon = icon('close');
// Not one of ours but shadcn's own (lucide's loader-circle): it turns, and an open ring is what reads as turning. It
// takes everything it is given, since Button and screen readers know it by that.
export const Loader2Icon = (props: SVGProps<SVGSVGElement>) => (
  <svg
    viewBox="0 0 24 24"
    width={24}
    height={24}
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    {...props}
  >
    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
  </svg>
);
