import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Flag, FlagOff, MessageSquareText, Send } from "lucide-react";
import { addBookingNote, flagBooking, resendDriverSms, unflagBooking, type AdminBookingDetail } from "../../../lib/bookings-api.js";
import { ApiClientError } from "../../../lib/api.js";
import { nairobiDateTime } from "../../../lib/review-cases.js";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/**
 * The safe actions on a booking (2026-12-17): an internal note, a
 * follow-up flag, and sending the driver's job text again. None of them
 * moves money or changes what the renter or owner sees; the API audits
 * each. Kept out of `pages/BookingDetail.tsx` so that page stays a plain
 * read of the record.
 *
 * Every action re-reads the booking (`["admin", "bookings", id]`) and the
 * list (`["admin", "bookings", "list"]`, for the flag marker) on success,
 * and says what went wrong in one line when it didn't.
 */
const KEY = (id: string) => ["admin", "bookings", id];
const LIST_KEY = ["admin", "bookings", "list"];

function failWords(e: unknown): string {
  if (e instanceof ApiClientError) return e.message;
  return "That didn't go through. Try again.";
}

/** Flag / clear flag and resend, for the header. */
export function BookingActionBar({ b, online }: { b: AdminBookingDetail; online: boolean }): JSX.Element {
  const qc = useQueryClient();
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: KEY(b.id) }), qc.invalidateQueries({ queryKey: LIST_KEY })]);
  const [flagOpen, setFlagOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [resendOpen, setResendOpen] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; words: string } | null>(null);

  const flag = useMutation({
    networkMode: "always",
    mutationFn: (r: string) => flagBooking(b.id, r),
    onSuccess: async () => {
      setFlagOpen(false);
      setReason("");
      setNotice({ tone: "ok", words: "Flagged. It shows on the list with a marker." });
      await refresh();
    },
    onError: (e) => setNotice({ tone: "bad", words: failWords(e) }),
  });
  const unflag = useMutation({
    networkMode: "always",
    mutationFn: () => unflagBooking(b.id),
    onSuccess: async () => {
      setNotice({ tone: "ok", words: "Flag cleared." });
      await refresh();
    },
    onError: (e) => setNotice({ tone: "bad", words: failWords(e) }),
  });
  const resend = useMutation({
    networkMode: "always",
    mutationFn: () => resendDriverSms(b.id),
    onSuccess: async (r) => {
      setResendOpen(false);
      setNotice({ tone: "ok", words: r.sent_at ? `Text sent to the driver at ${nairobiDateTime(r.sent_at)}.` : "The text was not sent: the driver has no phone on file." });
      await refresh();
    },
    onError: (e) => setNotice({ tone: "bad", words: failWords(e) }),
  });
  const busy = flag.isPending || unflag.isPending || resend.isPending;

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {notice && (
        <p className={cn("m-0 mr-1 text-[12px]", notice.tone === "ok" ? "text-[#13724A]" : "text-[#B42318]")} role="status">
          {notice.words}
        </p>
      )}
      {b.can_resend_driver_sms && (
        <Popover open={resendOpen} onOpenChange={setResendOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" disabled={busy || !online}>
              <Send className="!h-4 !w-4" /> Resend driver text
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80">
            <p className="m-0 text-[13px] font-semibold">Send the driver's job text again?</p>
            <p className="m-0 mt-1 text-[12px] leading-snug text-muted-foreground">
              {b.driver ? `${b.driver.full_name} gets the job details again` : "The driver gets the job details again"}
              {b.type === "driver_only" ? ", with a new pickup code. The old code stops working." : "."}
            </p>
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setResendOpen(false)} disabled={resend.isPending}>
                Keep it
              </Button>
              <Button size="sm" onClick={() => resend.mutate()} disabled={resend.isPending}>
                {resend.isPending ? "Sending" : "Send again"}
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      )}
      {b.flag ? (
        <Button variant="outline" className="border-[#F3DCA8] bg-[#FFF7E6] text-[#8A4B00] hover:bg-[#FFF1D6]" disabled={busy || !online} onClick={() => unflag.mutate()} title={`Flagged by ${b.flag.by}, ${nairobiDateTime(b.flag.at)}: ${b.flag.reason}`}>
          <FlagOff className="!h-4 !w-4" /> Clear flag
        </Button>
      ) : (
        <Popover open={flagOpen} onOpenChange={setFlagOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" disabled={busy || !online}>
              <Flag className="!h-4 !w-4" /> Flag for follow-up
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80">
            <label className="grid gap-1.5 text-[13px] font-semibold">
              Why does this need following up?
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={300}
                rows={3}
                placeholder="Renter says the car was not at the pickup point"
                className="w-full resize-none rounded-md border border-input bg-card px-3 py-2 text-[13px] font-normal shadow-sm placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/15"
              />
            </label>
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground">{reason.trim().length} of 300</span>
              <Button size="sm" onClick={() => flag.mutate(reason.trim())} disabled={flag.isPending || reason.trim().length === 0}>
                {flag.isPending ? "Flagging" : "Flag it"}
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}

/** The follow-up flag as a line under the header, when there is one. */
export function BookingFlagLine({ b }: { b: AdminBookingDetail }): JSX.Element | null {
  if (!b.flag) return null;
  return (
    <p className="m-0 mb-4 flex items-start gap-2 rounded-[10px] border border-[#F3DCA8] bg-[#FFF7E6] px-4 py-2.5 text-[13px] text-[#7A4B00]" role="status">
      <Flag className="mt-0.5 h-4 w-4 shrink-0 fill-[#E5383B] text-[#E5383B]" aria-hidden="true" />
      <span>
        <strong className="font-semibold">Flagged for follow-up</strong> by {b.flag.by}, {nairobiDateTime(b.flag.at)}: {b.flag.reason}
      </span>
    </p>
  );
}

/** Internal notes: the list, newest first, and a composer. */
export function BookingNotes({ b, online }: { b: AdminBookingDetail; online: boolean }): JSX.Element {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const add = useMutation({
    networkMode: "always",
    mutationFn: (body: string) => addBookingNote(b.id, body),
    onSuccess: async () => {
      setText("");
      setError(null);
      await qc.invalidateQueries({ queryKey: KEY(b.id) });
    },
    onError: (e) => setError(failWords(e)),
  });
  const canSend = online && !add.isPending && text.trim().length > 0;
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,.04)]" aria-label="Internal notes">
      <h2 className="m-0 flex items-center justify-between border-b border-[#F1F2F5] bg-[#FAFBFC] px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[.08em] text-muted-foreground">
        Internal notes{b.notes.length > 0 && ` (${b.notes.length})`}
        <span className="normal-case tracking-normal">Ops only</span>
      </h2>
      <form
        className="grid gap-2 border-b border-[#F1F2F5] px-5 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSend) add.mutate(text.trim());
        }}
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && canSend) add.mutate(text.trim());
          }}
          maxLength={2000}
          rows={2}
          placeholder="What you were told, what you did, what to check next"
          aria-label="New note"
          className="w-full resize-y rounded-md border border-input bg-card px-3 py-2 text-[13px] shadow-sm placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/15"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted-foreground">{error ? <span className="text-[#B42318]">{error}</span> : "Ctrl+Enter adds it. Notes are never shown to the renter or the owner."}</span>
          <Button size="sm" type="submit" disabled={!canSend}>
            <MessageSquareText className="!h-3.5 !w-3.5" /> {add.isPending ? "Adding" : "Add note"}
          </Button>
        </div>
      </form>
      {b.notes.length === 0 ? (
        <p className="m-0 px-5 py-4 text-[13px] text-muted-foreground">No notes yet.</p>
      ) : (
        <ol className="m-0 grid list-none gap-0 p-0">
          {b.notes.map((n) => (
            <li key={n.id} className="grid gap-1 border-b border-[#F1F2F5] px-5 py-3 last:border-b-0">
              <p className="m-0 flex items-baseline justify-between gap-3 text-[11px] text-muted-foreground">
                <span className="font-semibold uppercase tracking-[.08em]">{n.admin_name}</span>
                <span className="[font-variant-numeric:tabular-nums]">{nairobiDateTime(n.created_at)}</span>
              </p>
              <p className="m-0 whitespace-pre-wrap break-words text-[13px] leading-snug">{n.body}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
