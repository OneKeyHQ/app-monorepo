// PROTO(wide-sidebar) — shadcn (base-nova) as it comes, by desktop-70/shadcn-trial/add.mjs. Only the icons are ours.
import { cn } from 'cn';

function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      className={cn('tw:animate-pulse tw:rounded-md tw:bg-muted', className)}
      {...props}
    />
  );
}

export { Skeleton };
