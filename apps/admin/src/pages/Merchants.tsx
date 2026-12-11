import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchAgents } from "../lib/agents-api.js";
import { getAdminClaims } from "../lib/auth.js";
import { fetchMerchants } from "../lib/merchants-api.js";
import { AGENT_ROSTER_KEY, MERCHANT_NOUN, agentParam, merchantItem, merchantsEmpty, merchantsKey } from "../lib/people-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { AgentFilter } from "../components/console/review/PeopleItems.js";
import { QueueList, useQueuePages } from "../components/console/review/QueueList.js";

/**
 * Every merchant with a vehicle, driver or document in front of Ops.
 *
 * Phase 7 O5a: on v2 through the shared list frame, not from a canvas or
 * preview screen. v1's call plus the cursor (v1 stopped at 25). v1's "Back
 * to vehicle review" is gone: it answered 403 without the vehicles queue.
 */
export function Merchants(): JSX.Element {
  usePageTitle("Merchants");
  // Who brought a merchant in is the owner's report (B2); a reviewer's
  // directory is unchanged.
  const isOwner = getAdminClaims()?.role === "admin_super";
  const [agent, setAgent] = useState("");
  const list = useQueuePages(merchantsKey(agent), (cursor) => fetchMerchants(cursor, agentParam(isOwner, agent)));
  const agents = useQuery({ queryKey: AGENT_ROSTER_KEY, queryFn: fetchAgents, enabled: isOwner });
  return (
    <QueueList
      {...list.state}
      title="Merchants"
      lede="Merchants with a vehicle, driver or document with us. Open one to see their whole fleet in one place before you judge any single car."
      banner={
        isOwner && (
          <AgentFilter
            agent={agent}
            onAgent={setAgent}
            agents={agents.data?.data}
            error={agents.isError}
            online={list.state.online}
            onRetry={() => void agents.refetch()}
          />
        )
      }
      noun={MERCHANT_NOUN}
      order="most waiting first"
      emptyBody={merchantsEmpty(agent)}
      items={list.rows.map((m) => merchantItem(m, isOwner))}
      total={list.first?.total ?? null}
    />
  );
}
