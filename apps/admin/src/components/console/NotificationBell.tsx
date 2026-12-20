import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
import { useLatestNotifications, useMarkAllRead, useUnreadCount } from "../../lib/notifications-api.js";
import { KIND_WORDS, URGENT_KINDS, badgeText, openPath, rowWords } from "../../lib/notifications-view.js";
import { agoWords } from "../../lib/orders-view.js";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * The masthead bell (2026-12-17): the signed-in admin's unread staff
 * notifications. The count polls every 30 seconds while the tab is visible
 * (the same cadence as the Bookings list's new-bookings count) on an
 * endpoint that doesn't count as activity, so an idle console still signs
 * out. A click opens the latest ten, unread first; a row opens its page
 * through `/notifications/:id/open` (marked read on the way). Not from a
 * canvas (none exists).
 */
export function NotificationBell(): JSX.Element {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { data: unread } = useUnreadCount();
  const latest = useLatestNotifications(open);
  const readAll = useMarkAllRead();
  const n = unread?.count ?? 0;
  const badge = badgeText(n);
  const items = latest.data?.items ?? [];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className="relative grid h-9 w-9 place-items-center rounded-full text-[#5A6373] outline-none transition-colors hover:bg-[#F1F3F6] hover:text-[#1A1F2B] focus-visible:ring-2 focus-visible:ring-[#5B6FE0]"
        aria-label={n > 0 ? `Notifications, ${n} unread` : "Notifications"}
      >
        <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
        {badge && (
          <span className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#E5383B] px-1 font-mono text-[10px] font-semibold leading-none text-white" aria-hidden="true">
            {badge}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-[360px] p-0" aria-label="Latest notifications">
        <div className="flex items-center gap-2 border-b border-[#F1F2F5] px-4 py-2.5">
          <p className="m-0 flex-1 text-[11px] font-semibold uppercase tracking-[.08em] text-muted-foreground">Notifications</p>
          {n > 0 && (
            <button type="button" className="text-[12px] font-semibold text-[#2C46D8] hover:underline disabled:opacity-50" onClick={() => readAll.mutate()} disabled={readAll.isPending}>
              Mark all read
            </button>
          )}
        </div>
        {latest.isLoading ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        ) : latest.isError ? (
          <p className="m-0 px-4 py-4 text-[13px] text-muted-foreground">The notifications didn't load. Open the page to try again.</p>
        ) : items.length === 0 ? (
          <p className="m-0 px-4 py-4 text-[13px] text-muted-foreground">Nothing yet. New bookings, overdue handovers, sign-ups and payouts in your queues show here.</p>
        ) : (
          <ul className="m-0 max-h-[420px] list-none overflow-y-auto p-0">
            {items.map((x) => (
              <li key={x.id} className="border-t border-[#F4F5F7] first:border-t-0">
                <button
                  type="button"
                  className={cn("flex w-full items-start gap-2.5 px-4 py-2.5 text-left outline-none hover:bg-[#FAFBFC] focus-visible:bg-[#FAFBFC]", !x.read_at && "bg-[#F7F8FF]")}
                  aria-label={rowWords(x)}
                  onClick={() => {
                    setOpen(false);
                    navigate(openPath(x));
                  }}
                >
                  <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", x.read_at ? "bg-transparent" : "bg-[#2C46D8]")} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-[13px]", x.read_at ? "font-medium text-muted-foreground" : "font-semibold text-foreground")}>{x.title}</span>
                    {x.body && <span className="block truncate text-[12px] text-muted-foreground">{x.body}</span>}
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">
                      <span className={cn(URGENT_KINDS.has(x.kind) && "font-semibold text-[#B42318]")}>{KIND_WORDS[x.kind] ?? "Notice"}</span>, {agoWords(x.created_at)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="border-t border-[#F1F2F5] px-4 py-2">
          <Link to="/notifications" className="text-[12px] font-semibold text-[#2C46D8] hover:underline" onClick={() => setOpen(false)}>
            All notifications
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
