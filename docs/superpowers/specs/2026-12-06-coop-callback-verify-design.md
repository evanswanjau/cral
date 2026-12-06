# Co-op callback verification: merge into develop (short design)

Approved by the owner 2026-12-06.

## Why

Co-op M-Pesa payments never settle in production. Co-op calls
`POST /payments/coopbank/callback` without the HTTP Basic credentials we
set (the live KES 1 push of 2026-11-09 got 401), and the 5-minute status
sweep finds no receipt because Co-op's STK Status answer carries it only
inside the narration (`<narration>~<receipt>~<date>`). The customer pays;
the booking (or sale-fee invoice) stays unpaid.

## Goals / non-goals / anti-goals

- Goal: a successful Co-op push settles, within seconds via the callback
  or within 5 minutes via the sweep.
- Non-goal: deciding what a cancelled push looks like (not yet seen; it
  stays pending until it expires).
- Anti-goal: anything a forged callback could use to mark money paid or
  sent. The callback body is never evidence.

## Approaches

1. **Merge `feature/coop-callback-verify` (eea8de5) as built** - chosen.
   The callback reads only `MessageReference`; for an open request of ours
   it asks Co-op (STK Status Enquiry / Transaction Status) and settles from
   that answer through `applySettlement` / `settleDisbursement`. The sweep
   learns the narration receipt and requires the answer's reference to
   match.
2. Re-build from scratch on develop - rejected: redoes reviewed thinking
   for no gain.
3. Keep HTTP Basic and ask Co-op to send credentials - rejected: blocked on
   Co-op, and payments stay broken meanwhile.

## Decided

- The CLAUDE.md edits on the branch move into
  `docs/decisions/payments.md` (CLAUDE.md has since been slimmed; payment
  rules live there). CLAUDE.md keeps develop's version.
- Review against develop's payments service, which since gained invoices
  (`inv_`, sale fees, boosts): an invoice paid by Co-op must settle through
  the callback path too. Add a test for it.
- Gate, push to develop. Production only on the owner's "ship".

## Left to the builder

Conflict resolution details, test shape.
