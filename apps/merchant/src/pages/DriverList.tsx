import { useRef } from "react";
import { ActionLink, ListPage, showing } from "@/components/list/ListPage";
import { DriverRows } from "../components/drivers/DriverRows.js";
import { useDriverPages } from "../lib/drivers-api.js";
import { usePageTitle } from "../lib/use-page-title.js";

/**
 * `/drivers` on v2 (Phase 7 M4): who needs something first, then every
 * driver through the cursor. The look is the admin
 * Portal's (`components/list`).
 */
export function DriverList(): JSX.Element {
  usePageTitle("Your drivers");
  const q = useDriverPages();

  const lastCounts = useRef(q.data?.pages[0]?.counts);
  if (q.data?.pages[0]) lastCounts.current = q.data.pages[0].counts;
  const counts = lastCounts.current;
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];
  const sentBack = counts?.needs_action ?? 0;
  const onlyOne = sentBack === 1 ? rows.find((d) => d.status === "action" || d.status === "rejected") : undefined;

  return (
    <ListPage
      title="Your drivers"
      lede="Drivers hirers can book with one of your cars, or to drive their own. Reviewers check each one before they can be booked."
      // One primary per view: the empty state carries its own when there is nothing yet.
      actions={
        <ActionLink to="/drivers/new" primary={counts?.all !== 0}>
          Add a driver
        </ActionLink>
      }
      alert={
        sentBack > 0
          ? {
              words: `${sentBack} ${sentBack === 1 ? "driver needs" : "drivers need"} something from you`,
              action: onlyOne && (
                <ActionLink to={`/drivers/${onlyOne.id}`} small>
                  Open {onlyOne.full_name}
                </ActionLink>
              ),
            }
          : null
      }
      q={q}
      count={rows.length}
      noun="drivers"
      empty={{
        title: "No drivers yet",
        body: "Add yourself or someone who drives for you. You need their licence, national ID and KRA PIN.",
        action: (
          <ActionLink to="/drivers/new" primary>
            Add a driver
          </ActionLink>
        ),
      }}
      foot={showing(rows.length, counts?.all, "drivers")}
    >
      <DriverRows rows={rows} />
    </ListPage>
  );
}
