import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ActionLink, ListPage, showing } from "@/components/list/ListPage";
import { Button } from "@/components/ui/button";
import { FILTER_ORDER, filterLabel } from "../components/portal/status.js";
import { VehicleRows } from "../components/vehicles/VehicleRows.js";
import { plateWords } from "../lib/vehicle-view.js";
import { useVehiclePages, type VehicleFilter } from "../lib/vehicles-api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useOffering } from "../lib/use-offering.js";

const FILTERS = new Set<string>(FILTER_ORDER);
// The API's "live" bucket holds paused listings too, so the chip says so.
const chipLabel = (f: VehicleFilter) => (f === "live" ? "Live and paused" : filterLabel(f));

/**
 * `/vehicles` on v2 (Phase 7 M3a): what's sent back first, filters
 * with the API's whole-set counts, rows as links, every page through the
 * cursor. Named for the fleet (vehicles, trucks or machines). The look is the admin
 * Portal's (`components/list`).
 */
export function VehicleList(): JSX.Element {
  const { fleet } = useOffering();
  usePageTitle(`Your ${fleet.many}`);
  // Today links here with ?filter=needs_action; only a known filter is taken.
  const [params] = useSearchParams();
  const asked = params.get("filter");
  const [filter, setFilter] = useState<VehicleFilter>(asked && FILTERS.has(asked) ? (asked as VehicleFilter) : "all");
  const q = useVehiclePages(filter);

  // Keep the last whole-set counts while a new filter's first page loads, so the chips don't blank.
  const lastCounts = useRef(q.data?.pages[0]?.counts);
  if (q.data?.pages[0]) lastCounts.current = q.data.pages[0].counts;
  const counts = lastCounts.current;
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];

  const sentBack = counts?.needs_action ?? 0;
  // One sent back and on screen: straight to it, as the old banner did. More: the filter.
  const onlyOne = sentBack === 1 ? rows.find((v) => v.status === "action" || v.status === "rejected") : undefined;

  return (
    <ListPage
      title={`Your ${fleet.many}`}
      lede="Everything you've listed, and where each one stands with CRAL."
      // One primary per view: the empty state carries its own when there is nothing yet.
      actions={
        <ActionLink to="/vehicles/new" primary={counts?.all !== 0}>
          Add a {fleet.one}
        </ActionLink>
      }
      alert={
        sentBack > 0 && filter !== "needs_action"
          ? {
              words: `${sentBack} ${sentBack === 1 ? `${fleet.one} needs` : `${fleet.many} need`} something from you`,
              action: onlyOne ? (
                <ActionLink to={`/vehicles/${onlyOne.id}`} small>
                  Open {plateWords(onlyOne)}
                </ActionLink>
              ) : (
                <Button variant="outline" className="text-foreground max-[899px]:h-11" onClick={() => setFilter("needs_action")}>
                  {sentBack === 1 ? "Show it" : "Show them"}
                </Button>
              ),
            }
          : null
      }
      filters={{
        label: `Filter ${fleet.many}`,
        value: filter,
        onChange: setFilter,
        options: FILTER_ORDER.map((f) => ({ key: f, label: chipLabel(f), count: counts?.[f] })),
      }}
      q={q}
      count={rows.length}
      noun={fleet.many}
      empty={
        filter === "all"
          ? {
              title: `No ${fleet.many} yet`,
              body: `Add your first ${fleet.one} to start taking bookings on CRAL.`,
              action: (
                <ActionLink to="/vehicles/new" primary>
                  Add a {fleet.one}
                </ActionLink>
              ),
            }
          : { title: `Nothing in ${chipLabel(filter).toLowerCase()}`, body: "Listings show up here once they match this filter.", filtered: true }
      }
      foot={showing(rows.length, counts?.[filter], fleet.many)}
    >
      <VehicleRows rows={rows} label={`Your ${fleet.many}`} />
    </ListPage>
  );
}
