import { Link, useOutletContext } from "react-router-dom";
import { Button, ClearState, EmptyState, ErrorState, Icon, OfflineState, Skeleton, useOnline } from "@cral/ui/v2";
import { useInbox } from "../lib/inbox-api.js";
import { inboxView, rowName, waited, type InboxRowView } from "../lib/inbox-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import type { AdminMe } from "../lib/auth-api.js";

/**
 * The Ops Inbox (Phase 7 O1, spec 5.3): one row per queue with something
 * waiting on the signed-in admin - group, name, how long the oldest has
 * waited, count - each opening the queue's own page. Scoped by the API
 * (`GET /admin/inbox`); labels and routes from `INBOX_QUEUES`.
 *
 * Follows the approved R5 preview (`packages/ui/preview/screens/OpsInbox.tsx`)
 * built from `@cral/ui/v2`; not from a canvas file (none exists for it).
 * The preview's "Recent" table is left out: it has no endpoint and would
 * put names, phones and amounts on the Inbox.
 */
export function Inbox(): JSX.Element {
  usePageTitle("Inbox");
  // AppLayout loads the admin before any page renders and hands it down.
  const me = useOutletContext<AdminMe | undefined>();
  const online = useOnline();
  const { data, isError, isFetching, refetch } = useInbox({ refetchOnMount: "always" });
  const retry = () => void refetch();

  let body: JSX.Element;
  if (!data || !me) {
    if (!online) body = <OfflineState onRetry={retry} />;
    else if (isError) body = <ErrorState onRetry={retry} />;
    else
      body = (
        <div className="ops-inbox__skel" role="status" aria-busy="true" aria-label="Loading the inbox">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} h={56} r={8} />
          ))}
        </div>
      );
  } else {
    const view = inboxView(data, me.role);
    body = (
      <>
        {(isError || !online) && (
          <p className="ops-inbox__stale">
            <span>{online ? "These counts didn't refresh." : "You're offline."} They may be out of date.</span>
            {online && (
              <Button variant="secondary" size="md" icon="refresh" onClick={retry} disabled={isFetching}>
                Try again
              </Button>
            )}
          </p>
        )}
        {view.kind === "unassigned" && (
          <div className="ops-inbox__card">
            <EmptyState title="Nothing assigned yet">Your account has no queues yet. Ask the owner to assign you one in Settings.</EmptyState>
          </div>
        )}
        {view.kind === "clear" && (
          <div className="ops-inbox__card">
            <ClearState title="Nothing waiting">Nothing is waiting on you.</ClearState>
          </div>
        )}
        {view.kind === "rows" && (
          <ul className="ops-inbox__list" aria-label="Queues">
            {view.rows.map((r) => (
              <li key={r.key}>
                <QueueRow r={r} />
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }

  return (
    <div className="ops-inbox">
      <header className="ops-inbox__head">
        <h1 className="cr-title ops-inbox__h">Inbox</h1>
        <p className="cr-muted">Everything waiting on you.</p>
      </header>
      {body}
    </div>
  );
}

function QueueRow({ r }: { r: InboxRowView }): JSX.Element {
  return (
    <Link to={r.to} className="ops-queue" aria-label={rowName(r)}>
      <span className="ops-queue__group" aria-hidden="true">
        {r.group}
      </span>
      <span className="ops-queue__label" aria-hidden="true">
        {r.label}
      </span>
      <span className="ops-queue__oldest cr-muted" aria-hidden="true">
        {r.oldestAt && (
          <>
            oldest <time dateTime={r.oldestAt}>{waited(r.oldestAt)}</time>
          </>
        )}
      </span>
      <span className="ops-queue__count cr-money" aria-hidden="true">
        {r.count}
      </span>
      <Icon name="chevron-right" size={18} />
    </Link>
  );
}
