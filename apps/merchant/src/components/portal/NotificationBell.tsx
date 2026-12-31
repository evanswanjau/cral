import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useLatestNotifications, useMarkAllNotificationsRead, useMarkNotificationRead } from "../../lib/notifications-api.js";
import { kindIcon, whenWords } from "../../lib/notifications-view.js";
import { clean } from "../../lib/payout-view.js";

/**
 * The top bar's bell, after the admin Portal's: the unread count, and from
 * 900px a list of the latest ten. A row marks itself read and opens its
 * page. On a phone the bell goes straight to the Notifications page.
 */
const TRIGGER =
  "relative h-11 w-11 place-items-center rounded-full text-[#5A6373] outline-none transition-colors hover:bg-[#F1F3F6] hover:text-[#1A1F2B] focus-visible:ring-2 focus-visible:ring-[#5B6FE0]";

export function NotificationBell({ unread }: { unread: number }): JSX.Element {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const latest = useLatestNotifications(open);
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const items = latest.data?.data ?? [];
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";
  const face = (
    <>
      <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
      {unread > 0 && (
        <span className="absolute right-0.5 top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#D81E32] px-1 font-mono text-[10px] font-semibold leading-none text-white" aria-hidden="true">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </>
  );

  return (
    <>
      <Link to="/notifications" className={cn(TRIGGER, "grid min-[900px]:hidden")} aria-label={label}>
        {face}
      </Link>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger className={cn(TRIGGER, "hidden min-[900px]:grid")} aria-label={label}>
          {face}
        </PopoverTrigger>
        <PopoverContent className="w-[360px] p-0" aria-label="Latest notifications">
          <div className="flex items-center gap-2 border-b border-[#F1F2F5] px-4 py-2.5">
            <p className="m-0 flex-1 text-[13px] font-semibold">Notifications</p>
            {unread > 0 && (
              <button type="button" className="rounded text-[12px] font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" onClick={() => markAll.mutate()} disabled={markAll.isPending}>
                Mark all read
              </button>
            )}
          </div>
          {latest.isPending ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          ) : latest.isError ? (
            <p className="m-0 px-4 py-4 text-[13px] text-muted-foreground">Notifications didn't load. Open the page to try again.</p>
          ) : items.length === 0 ? (
            <p className="m-0 px-4 py-4 text-[13px] text-muted-foreground">Nothing yet. Booking requests, payouts and reviewer notes show here.</p>
          ) : (
            <ul className="m-0 max-h-[420px] list-none overflow-y-auto p-0">
              {items.map((x) => (
                <li key={x.id} className="border-t border-[#F4F5F7] first:border-t-0">
                  <button
                    type="button"
                    className={cn("flex w-full items-start gap-2.5 px-4 py-2.5 text-left outline-none hover:bg-[#FAFBFC] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", !x.read && "bg-[#F7F8FF]")}
                    onClick={() => {
                      if (!x.read) markRead.mutate(x.id);
                      setOpen(false);
                      navigate(x.cta_href ?? "/notifications");
                    }}
                  >
                    <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", x.read ? "bg-transparent" : "bg-primary")} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate text-[13px]", x.read ? "font-medium text-muted-foreground" : "font-semibold text-foreground")}>
                        {clean(x.title).trim()}
                        {!x.read && <span className="sr-only">, unread</span>}
                      </span>
                      {x.body && <span className="block truncate text-[12px] text-muted-foreground">{clean(x.body).trim()}</span>}
                      <span className="mt-0.5 block text-[11px] text-muted-foreground">
                        {kindIcon(x.kind).word}, {whenWords(x.occurred_at)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-[#F1F2F5] px-4 py-2">
            <Link to="/notifications" className="rounded text-[12px] font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setOpen(false)}>
              All notifications
            </Link>
          </div>
        </PopoverContent>
      </Popover>
    </>
  );
}
