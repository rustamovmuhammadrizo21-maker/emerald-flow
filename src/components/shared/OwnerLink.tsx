import { ArrowUpRight, BadgeCheck } from 'lucide-react';
import { cn } from '@/lib/utils';

export const OWNER_URL = 'https://mukhammadrizos-portfolio.web.app/';

/** "Owner" badge that opens the app owner's portfolio in a new tab. */
export function OwnerLink({ collapsed = false, className }: { collapsed?: boolean; className?: string }) {
  return (
    <a
      href={OWNER_URL}
      target="_blank"
      rel="noopener noreferrer"
      title="Owner — open portfolio"
      aria-label="Owner — open portfolio in a new tab"
      className={cn(
        'group inline-flex items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5 text-[12.5px] font-medium text-muted transition-colors hover:border-emerald/40 hover:bg-mint-light hover:text-emerald-dark dark:hover:text-emerald',
        collapsed && 'justify-center px-0',
        className,
      )}
    >
      <BadgeCheck className="size-4 shrink-0 text-emerald" aria-hidden />
      {!collapsed && (
        <>
          <span>Owner</span>
          <ArrowUpRight className="ml-auto size-3.5 opacity-60 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:opacity-100" aria-hidden />
        </>
      )}
    </a>
  );
}
