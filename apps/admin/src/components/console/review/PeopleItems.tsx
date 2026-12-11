import type { ReactNode } from "react";
import { Button, Field, Icon, Select } from "@cral/ui/v2";
import { displayPhone, whatsappHref, type AgentMerchant, type AgentSummary } from "../../../lib/agents-api.js";
import {
  FILL_WAITING_WORDS,
  SEARCH_MAX,
  agentOptions,
  agentRowActions,
  agentRowNotes,
  agentStatusView,
  fillButtonId,
  listOf,
  ownerName,
  shareHref,
  type LinkState,
  type RowNotice,
} from "../../../lib/people-view.js";
import { QueueStatus } from "./QueueList.js";

/**
 * Props-only pieces of the People lists (Phase 7 O5a), so they render in
 * a test. Not from a canvas or preview screen: built from `@cral/ui/v2`,
 * classes `ops-people*` in `apps/admin/src/index.css`. Phone first: an
 * agent uses My merchants in the field.
 */

/** The owner's agent filter on Merchants. Its roster failing never hides the list. */
export function AgentFilter({
  agent,
  onAgent,
  agents,
  error,
  online,
  onRetry,
}: {
  agent: string;
  onAgent: (agent: string) => void;
  agents: AgentSummary[] | undefined;
  error: boolean;
  online: boolean;
  onRetry: () => void;
}): JSX.Element {
  return (
    <div className="ops-people__filter">
      <Select label="Agent" value={agent} onChange={(e) => onAgent(e.target.value)} options={agentOptions(agents ?? [])} />
      {!agents && error && (
        <div className="ops-list__stale ops-people__retry" role="alert">
          <span>The list of agents didn&apos;t load.{!online && " You're offline: try again once you're back."}</span>
          <Button variant="secondary" size="md" icon="refresh" onClick={onRetry} disabled={!online}>
            Try again
          </Button>
        </div>
      )}
    </div>
  );
}

export function AgentSearch({ value, onChange }: { value: string; onChange: (value: string) => void }): JSX.Element {
  return (
    <div className="ops-people__filter">
      <Field
        label="Search by name, email or phone"
        type="search"
        icon="search"
        value={value}
        maxLength={SEARCH_MAX}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** The agent's personal sign-up link (AG2). v1 hid the whole card when it failed. */
export function SignupLink({
  state,
  url,
  copy,
  onCopy,
  onRetry,
}: {
  state: LinkState;
  url: string;
  copy: "idle" | "copied" | "failed";
  onCopy: () => void;
  onRetry: () => void;
}): JSX.Element {
  return (
    <section className="ops-people__link" aria-labelledby="signup-link">
      <h2 id="signup-link">Your sign-up link</h2>
      {state === "ready" ? (
        <>
          <div className="ops-people__linkrow">
            <code>{url}</code>
            <Button variant="secondary" size="md" icon={copy === "copied" ? "check" : undefined} onClick={onCopy}>
              {copy === "copied" ? "Copied" : "Copy link"}
            </Button>
            <a
              className="cr-btn cr-btn--secondary cr-btn--md ops-people__btn"
              href={shareHref(url)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Share on WhatsApp (opens WhatsApp)"
            >
              <Icon name="whatsapp" size={18} />
              Share on WhatsApp
            </a>
          </div>
          <p role="status" className="ops-people__copynote">
            {copy === "copied" ? "Link copied." : copy === "failed" ? "We couldn't copy it. Select the link and copy it yourself." : ""}
          </p>
        </>
      ) : state === "loading" ? (
        <p role="status">Loading your link.</p>
      ) : (
        <div className="ops-list__stale ops-people__retry" role="alert">
          <span>{state === "offline" ? "You're offline. Your link shows when you're back." : "Your link didn't load."}</span>
          {state === "error" && (
            <Button variant="secondary" size="md" icon="refresh" onClick={onRetry}>
              Try again
            </Button>
          )}
        </div>
      )}
      <p className="cr-muted">
        Owners who create an account through this link show up here as yours. If someone already has an account, the link
        doesn&apos;t move them.
      </p>
    </section>
  );
}

/** One owner an agent signed up. `children` is the open assist panel. */
export function AgentMerchantItem({
  m,
  owner,
  online,
  locked,
  resending,
  notice,
  onResend,
  onFill,
  children,
}: {
  m: AgentMerchant;
  /** The reader is the CRAL owner, who sees every agent's sign-ups. */
  owner: boolean;
  online: boolean;
  /** A resend is on its way, or its owner is being read again after one failed. */
  locked: boolean;
  resending: boolean;
  notice: RowNotice | null;
  onResend: () => void;
  onFill: () => void;
  children?: ReactNode;
}): JSX.Element {
  const name = ownerName(m);
  const can = agentRowActions(m);
  // Off but still focusable (`aria-disabled`), so the reason beside it can be read.
  const resendOff = !online
    ? "You're offline. Resend invite is off until you're back."
    : locked && !resending
      ? "Another invite is on its way. Wait for it to finish."
      : null;
  const fillOff = can.fill === "waiting";
  return (
    <article className="ops-people__row" aria-labelledby={`owner-${m.id}`}>
      <div className="ops-people__main">
        <h2 id={`owner-${m.id}`}>{name}</h2>
        <p>{listOf([m.phone && displayPhone(m.phone), m.email])}</p>
        {agentRowNotes(m, owner).map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <QueueStatus status={agentStatusView(m)} />
      <div className="ops-people__acts">
        {can.contact && m.phone !== null && (
          <>
            <a className="cr-btn cr-btn--secondary cr-btn--md ops-people__btn" href={`tel:${m.phone}`} aria-label={`Call ${name}`}>
              <Icon name="phone" size={18} />
              Call
            </a>
            <a
              className="cr-btn cr-btn--secondary cr-btn--md ops-people__btn"
              href={whatsappHref(m.phone)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`WhatsApp ${name} (opens WhatsApp)`}
            >
              <Icon name="whatsapp" size={18} />
              WhatsApp
            </a>
          </>
        )}
        {can.resend && (
          <Button
            variant="secondary"
            size="md"
            aria-disabled={resendOff || resending ? true : undefined}
            aria-describedby={resendOff ? `resend-${m.id}` : undefined}
            loading={resending}
            onClick={resendOff ? undefined : onResend}
            aria-label={`Resend invite to ${name}`}
          >
            Resend invite
          </Button>
        )}
        {can.fill !== "off" && (
          <Button
            id={fillButtonId(m.id)}
            variant="secondary"
            size="md"
            aria-disabled={fillOff ? true : undefined}
            aria-describedby={fillOff ? `fill-${m.id}` : undefined}
            onClick={fillOff ? undefined : onFill}
            aria-label={`Fill in onboarding for ${name}`}
          >
            Fill in onboarding
          </Button>
        )}
      </div>
      {can.resend && resendOff && (
        <p className={online ? "cr-visually-hidden" : "ops-people__wide"} id={`resend-${m.id}`}>
          {resendOff}
        </p>
      )}
      {fillOff && (
        <p className="ops-people__wide" id={`fill-${m.id}`}>
          {FILL_WAITING_WORDS}
        </p>
      )}
      {/* Always here, so a screen reader hears what is put in it. */}
      <div className="ops-people__status" role="status">
        {notice && <p className={notice.ok ? "ops-people__wide ops-people__ok" : "ops-people__wide ops-list__alert"}>{notice.text}</p>}
      </div>
      {children && <div className="ops-people__wide">{children}</div>}
    </article>
  );
}
