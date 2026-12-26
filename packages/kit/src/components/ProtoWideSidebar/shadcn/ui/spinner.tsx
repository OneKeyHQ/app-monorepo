// PROTO(wide-sidebar) — shadcn (base-nova) as it comes, by desktop-70/shadcn-trial/add.mjs. All of it is shadcn's, its ring too.
import { cn } from 'cn';

import { Loader2Icon } from '../icons';

function Spinner({ className, ...props }: React.ComponentProps<'svg'>) {
  return (
    <Loader2Icon
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={cn('tw:size-4 tw:animate-spin', className)}
      {...props}
    />
  );
}

export { Spinner };
