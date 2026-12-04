import type { ComponentProps, ReactNode } from 'react';

import { ScrollView } from '@onekeyhq/components';

/** The desktop toolbar row is web-only; a plain sideways scroll elsewhere. */
export function ToolbarScrollView({
  children,
  ...props
}: Omit<ComponentProps<typeof ScrollView>, 'horizontal'> & {
  children: ReactNode;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} {...props}>
      {children}
    </ScrollView>
  );
}
