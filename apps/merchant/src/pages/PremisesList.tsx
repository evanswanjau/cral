import { ActionLink, ListPage } from "@/components/list/ListPage";
import { PremisesRows } from "../components/premises/PremisesRows.js";
import { MIN_PHOTOS, useOutletPages } from "../lib/outlets-api.js";
import { pageCounts, premisesLede } from "../lib/premises-view.js";
import { usePageTitle } from "../lib/use-page-title.js";

/**
 * "Your premises" on v2 (Phase 7 M6a): what needs you first, then every
 * premises through the cursor. A visit shows only when CRAL recorded one.
 * The look is the admin
 * Portal's (`components/list`).
 */
export function PremisesList(): JSX.Element {
  usePageTitle("Your premises");
  const q = useOutletPages();

  const counts = pageCounts(q.data?.pages);
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];
  const sentBack = counts?.needs_action ?? 0;
  const onlyOne = sentBack === 1 ? rows.find((o) => o.status === "action" || o.status === "rejected") : undefined;

  return (
    <ListPage
      title="Your premises"
      // Neutral until every page is in: a later page may hold the other kind.
      lede={premisesLede(q.hasNextPage ? [] : rows.map((o) => o.kind))}
      // One primary per view: the empty state carries its own when there is nothing yet.
      actions={
        <ActionLink to="/premises/new" primary={counts?.all !== 0}>
          Add premises
        </ActionLink>
      }
      alert={
        sentBack > 0
          ? {
              words: `${sentBack} ${sentBack === 1 ? "premises needs" : "premises need"} something from you`,
              action: onlyOne && (
                <ActionLink to={`/premises/${onlyOne.id}`} small>
                  Open {onlyOne.name}
                </ActionLink>
              ),
            }
          : null
      }
      q={q}
      count={rows.length}
      noun="premises"
      empty={{
        title: "No premises yet",
        body: `Add your garage or parts shop: its name, address, opening hours and at least ${MIN_PHOTOS} photos. Have more than one branch? Add each one.`,
        action: (
          <ActionLink to="/premises/new" primary>
            Add premises
          </ActionLink>
        ),
      }}
      foot={counts && `${counts.all} premises - ${counts.live} live`}
    >
      <PremisesRows rows={rows} />
    </ListPage>
  );
}
