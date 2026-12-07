import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, EmptyState, ErrorState, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import { detailState } from "../lib/listing-detail.js";
import { ApiClientError } from "../lib/api.js";
import { listSessions, logout, revokeSession } from "../lib/auth-api.js";
import { setSession } from "../lib/auth.js";
import { SessionList } from "../components/account/SessionList.js";
import "../components/account/account.css";

/**
 * `/account` - where you're signed in (spec 5's `/auth/sessions`), on v2
 * in Phase 7 C6. Not from a canvas file. Sign out one other device, or
 * every device (asked first). 2FA and closing an account are not in the
 * customer app (`identity-auth.md`); C6 adds neither.
 */
export function Sessions(): JSX.Element {
  usePageTitle("Your account");
  const online = useOnline();
  const queryClient = useQueryClient();
  const [confirmAll, setConfirmAll] = useState(false);
  const q = useQuery({ queryKey: ["sessions"], queryFn: listSessions });
  const screen = detailState({ hasData: !!q.data, isPending: q.isPending, fetchStatus: q.fetchStatus, error: q.error, online });
  const slow = useSlow(screen === "loading");

  const revoke = useMutation({
    mutationFn: revokeSession,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["sessions"] }),
  });
  const everywhere = useMutation({
    mutationFn: () => logout(true),
    onSuccess: () => setSession(null),
  });
  const failed = revoke.error ?? everywhere.error;

  return (
    <div className="cral-acct">
      <h1 className="cr-title cral-acct__h">Your account</h1>
      <section className="cral-acct__section" aria-labelledby="acct-devices">
        <div className="cral-acct__head">
          <div>
            <h2 id="acct-devices" className="cral-acct__sub" style={{ margin: 0, color: "var(--cr-ink)" }}>
              Where you're signed in
            </h2>
          </div>
          {screen === "ready" && !confirmAll && (
            <Button variant="secondary" size="sm" onClick={() => setConfirmAll(true)}>
              Sign out everywhere
            </Button>
          )}
        </div>

        {confirmAll && (
          <div className="cral-row">
            <p className="cral-row__strong">Sign out on every device, this one too?</p>
            <div className="cral-row__actions">
              <Button variant="danger" loading={everywhere.isPending} disabled={everywhere.isPending} onClick={() => everywhere.mutate()}>
                Yes, sign out everywhere
              </Button>
              <Button variant="ghost" disabled={everywhere.isPending} onClick={() => setConfirmAll(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {failed && (
          <p className="cral-acct__error" role="alert">
            {failed instanceof ApiClientError ? failed.message : "Couldn't sign that out. Try again."}
          </p>
        )}

        {screen === "ready" && q.data ? (
          q.data.data.length === 0 ? (
            <EmptyState title="No devices signed in" />
          ) : (
            <SessionList sessions={q.data.data} revoking={revoke.isPending ? (revoke.variables ?? null) : null} onRevoke={(id) => revoke.mutate(id)} />
          )
        ) : screen === "loading" ? (
          <div className="cral-acct__list" aria-busy="true">
            {slow && <SlowBar />}
            <Skeleton h={72} r={12} />
            <Skeleton h={72} r={12} />
          </div>
        ) : screen === "offline" ? (
          <OfflineState onRetry={() => void q.refetch()} />
        ) : (
          <ErrorState onRetry={() => void q.refetch()} />
        )}
      </section>
    </div>
  );
}
