import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useOnline } from "@cral/ui/v2";
import { AddDone, AddForbidden, AddForm } from "../../components/console/review/AgentForms.js";
import {
  addBody,
  addOutcome,
  addReady,
  agentFormsOpenTo,
  checkAdded,
  listName,
  type AddInput,
  type AddOutcome,
} from "../../lib/agent-forms-view.js";
import { addAgentMerchant, fetchAgentMerchants } from "../../lib/agents-api.js";
import { getAdminClaims } from "../../lib/auth.js";
import { usePageTitle } from "../../lib/use-page-title.js";

const EMPTY: AddInput = { owner_type: "individual", name: "", email: "", phone: "" };

const read = (q: string) => fetchAgentMerchants({ q });

/**
 * Add merchant - one form, four fields (Phase 3, PR AG1,
 * `openapi/admin-agents.yaml`). Creates the owner's account and emails them
 * a link to set their own password; the agent never sees or sets it.
 *
 * Phase 7 O5c: on v2, not from a canvas or preview screen. v1's call, body
 * and key per press. A press with no usable answer searches My merchants
 * before another one can go (`lib/agent-forms-view.ts`).
 */
export function AddMerchant(): JSX.Element {
  usePageTitle("Add merchant");
  const queryClient = useQueryClient();
  const online = useOnline();
  const role = getAdminClaims()?.role;
  const list = listName(role === "admin_super");

  const [form, setForm] = useState<AddInput>(EMPTY);
  const [outcome, setOutcome] = useState<AddOutcome | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Each fresh form is its own mount: from the second on, its heading takes focus.
  const [round, setRound] = useState(0);

  const work = useMutation({
    // Never queued for later by React Query: a press either goes now or ends now.
    networkMode: "always",
    mutationFn: (job: { check: string } | { add: AddInput }) =>
      "check" in job
        ? checkAdded(job.check, list, read, true)
        : addOutcome(job.add, list, { post: () => addAgentMerchant(job.add), read }),
    onSuccess: (result) => {
      if (result.kind === "added" || result.kind === "listed") void queryClient.invalidateQueries({ queryKey: ["admin", "agents", "merchants"] });
    },
  });

  // Set from the press, not the mutation: Start again drops an answer still on its way.
  const go = (job: Parameters<typeof work.mutate>[0]) =>
    work.mutate(job, {
      onSuccess: (result) => {
        setOutcome(result);
        setAttempt((n) => n + 1);
      },
    });
  const startAgain = () => {
    work.reset();
    setForm(EMPTY);
    setOutcome(null);
    setRound((n) => n + 1);
  };

  if (!agentFormsOpenTo(role)) return <AddForbidden />;

  if (outcome?.kind === "added" || outcome?.kind === "listed") {
    return (
      <AddDone
        key="done"
        outcome={outcome}
        list={list}
        onAnother={startAgain}
      />
    );
  }

  const locked = outcome?.kind === "unclear" && outcome.locked;
  const checking = work.isPending && "check" in work.variables;

  return (
    <AddForm
      key={`form-${round}`}
      ownerType={form.owner_type}
      name={form.name}
      email={form.email}
      phone={form.phone}
      busy={work.isPending && !checking}
      checking={checking}
      online={online}
      problem={outcome}
      list={list}
      attempt={attempt}
      returned={round > 0}
      onOwnerType={(owner_type) => setForm((f) => ({ ...f, owner_type }))}
      onChange={(field, value) => {
        setForm((f) => ({ ...f, [field]: value }));
        // That field's error is about what was there before.
        setOutcome((o) => (o?.kind === "refused" && o.field === field ? null : o));
      }}
      onSubmit={() => {
        if (!addReady(form) || work.isPending || locked) return;
        setOutcome(null);
        go({ add: addBody(form) });
      }}
      onCheck={() => {
        if (work.isPending || outcome?.kind !== "unclear") return;
        go({ check: outcome.email });
      }}
      onStartAgain={startAgain}
    />
  );
}
