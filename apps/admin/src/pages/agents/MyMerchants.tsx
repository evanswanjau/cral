import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchAgentMerchants, fetchSignupLink, resendAgentInvite, type AgentMerchant } from "../../lib/agents-api.js";
import { getAdminClaims } from "../../lib/auth.js";
import {
  MERCHANT_NOUN,
  REREAD_MS,
  SIGNUP_LINK_KEY,
  agentMerchantsKey,
  fillButtonId,
  linkState,
  myMerchantsWords,
  resendOutcome,
  type RowNotice,
} from "../../lib/people-view.js";
import { endBy } from "../../lib/payouts-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { AgentMerchantItem, AgentSearch, SignupLink } from "../../components/console/review/PeopleItems.js";
import { QueueList, useQueuePages } from "../../components/console/review/QueueList.js";
import { AssistPanel } from "./AssistPanel.js";

/**
 * My merchants - the owners this sales agent signed up and how far each one
 * has got (Phase 3, PR AG1, `openapi/admin-agents.yaml`). An owner
 * (`admin_super`) sees every agent's sign-ups here, with the agent named.
 * The API does the scoping.
 *
 * Phase 7 O5a: on v2 through the shared list frame, not from a canvas or
 * preview screen. Same calls and keys as v1.
 */
export function MyMerchants(): JSX.Element {
  const isOwner = getAdminClaims()?.role === "admin_super";
  const words = myMerchantsWords(isOwner);
  usePageTitle(words.title);
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setQ(search.trim()), 250);
    return () => window.clearTimeout(t);
  }, [search]);

  const list = useQueuePages(agentMerchantsKey(q), (cursor) => fetchAgentMerchants(cursor ? { q, cursor } : { q }));
  const online = list.state.online;

  const [notice, setNotice] = useState<RowNotice | null>(null);
  const resend = useMutation({
    // Never queued for later by React Query: a press either goes now or fails now.
    networkMode: "always",
    mutationFn: (m: AgentMerchant) =>
      resendOutcome(m, {
        post: () => resendAgentInvite(m.id),
        read: async () => (await fetchAgentMerchants({ q: m.email })).data.find((row) => row.id === m.id) ?? null,
      }),
    // Awaited, so Resend stays locked until the list is read again.
    onSuccess: async (result) => {
      setNotice(result);
      // Bounded: an offline re-read is paused, and mustn't hold the lock.
      await endBy(queryClient.invalidateQueries({ queryKey: ["admin", "agents", "merchants"] }), REREAD_MS).catch(() => undefined);
    },
  });

  return (
    <QueueList
      {...list.state}
      title={words.title}
      lede={words.lede}
      actions={
        <Link to="/my-merchants/new" className="cr-btn cr-btn--primary cr-btn--md ops-people__btn">
          Add merchant
        </Link>
      }
      banner={
        // A 403 on the list is a 403 on the link too: say it once.
        (list.state.loaded || !list.state.forbidden) && (
          <>
            <SignupLinkCard online={online} />
            <AgentSearch value={search} onChange={setSearch} />
          </>
        )
      }
      noun={MERCHANT_NOUN}
      order="newest first"
      emptyBody={
        q ? "Nobody matches that search." : isOwner ? "No sales agent has signed anyone up yet." : "You haven't signed anyone up yet. Press Add merchant to start."
      }
      rows={list.rows.map((m) => ({
        id: m.id,
        node: (
          <Row
            m={m}
            owner={isOwner}
            online={online}
            locked={resend.isPending}
            resending={resend.isPending && resend.variables?.id === m.id}
            notice={notice?.id === m.id ? notice : null}
            onResend={() => {
              if (resend.isPending) return;
              setNotice(null);
              resend.mutate(m);
            }}
          />
        ),
      }))}
      total={list.first?.total ?? null}
    />
  );
}

function SignupLinkCard({ online }: { online: boolean }): JSX.Element {
  const link = useQuery({ queryKey: SIGNUP_LINK_KEY, queryFn: fetchSignupLink, staleTime: Infinity });
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (copy !== "copied") return;
    const t = window.setTimeout(() => setCopy("idle"), 2000);
    return () => window.clearTimeout(t);
  }, [copy]);
  const url = link.data?.url ?? "";

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopy("copied");
    } catch {
      // Clipboard blocked (an http page, an old browser): say so, the link
      // is selectable text right beside the button.
      setCopy("failed");
    }
  }

  return (
    <SignupLink
      state={linkState({ url, online, error: link.isError })}
      url={url}
      copy={copy}
      onCopy={() => void onCopy()}
      onRetry={() => void link.refetch()}
    />
  );
}

function Row(props: {
  m: AgentMerchant;
  owner: boolean;
  online: boolean;
  locked: boolean;
  resending: boolean;
  notice: RowNotice | null;
  onResend: () => void;
}): JSX.Element {
  const [assisting, setAssisting] = useState(false);
  const close = () => {
    setAssisting(false);
    // The panel held focus: hand it back to the button that opened it.
    window.setTimeout(() => document.getElementById(fillButtonId(props.m.id))?.focus(), 0);
  };
  return (
    <AgentMerchantItem {...props} onFill={() => setAssisting(true)}>
      {assisting && <AssistPanel m={props.m} onClose={close} />}
    </AgentMerchantItem>
  );
}
