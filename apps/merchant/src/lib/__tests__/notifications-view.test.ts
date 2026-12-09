import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { FeedRow } from "../../components/notifications/FeedRow.js";
import { AlertMatrix } from "../../components/settings/AlertMatrix.js";
import type { NotificationListResult, NotificationPreferenceRow, NotificationRow } from "../notifications-api.js";
import {
  NOTIFICATIONS_PAGE,
  channelWords,
  dayGroup,
  dayGroups,
  feedEmpty,
  feedFoot,
  feedKey,
  firstPage,
  kindIcon,
  lockedWords,
  notificationNextPage,
  prefsBody,
  prefsDirty,
  prefsDraft,
  switchName,
  urgentRow,
  urgentWords,
  whenWords,
} from "../notifications-view.js";

/**
 * Phase 7 M9b, the Notifications feed and Settings -> Notifications on
 * v2. Every page through the cursor under the `["notifications"]` prefix;
 * counts and urgent from page one; locked channels always sent on; SMS
 * claimed only with a verified phone; each switch named on its own.
 */

/** Markup as words: tags stripped and entities decoded, so the bans below read what a person sees. */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

const BANNED = [/%/, /deposit/i, /commission/i, /new device/i, /it's about your money/i, /[\u2013\u2014\u2026\u25cd\u2605]/];
const expectClean = (html: string) => {
  const words = text(html);
  for (const re of BANNED) expect(words).not.toMatch(re);
};
const render = (el: ReactElement) => renderToStaticMarkup(createElement(MemoryRouter, null, el));
const noop = () => undefined;

const row = (over: Partial<NotificationRow> = {}): NotificationRow => ({
  id: "ntf_1",
  category: "booking",
  kind: "hire",
  group: "Bookings",
  icon: "H",
  title: "New booking request",
  body: "Toyota Probox, 12 - 14 Dec",
  ref: "CB-261209-001",
  subject_type: "booking",
  subject_id: "bkg_1",
  occurred_at: "2026-12-09T05:00:00Z",
  read: false,
  cta: "Open booking",
  cta_href: "/bookings/bkg_1",
  ...over,
});

/** A row with no CTA (the API omits both keys then). */
const noLink = (r: NotificationRow): NotificationRow => {
  const copy = { ...r };
  delete copy.cta;
  delete copy.cta_href;
  return copy;
};

const page = (over: Partial<NotificationListResult> = {}): NotificationListResult => ({
  data: [row()],
  next_cursor: "cur_1",
  has_more: true,
  counts: { all: 40, unread: 3, bookings: 12, money: 10, documents: 8, ratings: 10 },
  unread: 3,
  urgent: row(),
  ...over,
});

const pref = (over: Partial<NotificationPreferenceRow> = {}): NotificationPreferenceRow => ({
  category: "booking",
  label: "New booking request",
  body: "A hirer asks for one of your vehicles.",
  kind: "hire",
  sms: true,
  email: false,
  locked: [],
  ...over,
});

const PREFS = [
  pref(),
  pref({ category: "payout", label: "Payout sent", body: "Money has left CRAL.", kind: "money", sms: true, email: true, locked: ["sms"] }),
  pref({ category: "review", label: "Reviewer note on a vehicle", body: "Something needs fixing.", kind: "doc", sms: true, email: true, locked: ["sms"] }),
  pref({ category: "rating", label: "Hirer rated you", body: "A rating on a finished hire.", kind: "rate", sms: false, email: true }),
];

describe("the feed's pages", () => {
  it("keys every filter under the notifications prefix, so mark read refreshes it", () => {
    expect(feedKey("unread")).toEqual(["notifications", "unread", "pages"]);
    expect(feedKey("all")[0]).toBe("notifications");
    expect(NOTIFICATIONS_PAGE).toBe(30);
  });

  it("follows the cursor only while has_more", () => {
    expect(notificationNextPage({ has_more: true, next_cursor: "cur_2" })).toBe("cur_2");
    expect(notificationNextPage({ has_more: false, next_cursor: "cur_2" })).toBeUndefined();
    expect(notificationNextPage({ has_more: true, next_cursor: null })).toBeUndefined();
  });

  it("reads counts and urgent from page one only", () => {
    const one = page();
    const two = page({ counts: { all: 0, unread: 0, bookings: 0, money: 0, documents: 0, ratings: 0 }, urgent: null });
    expect(firstPage([one, two])).toBe(one);
    expect(firstPage(undefined)).toBeNull();
  });

  it("hides the urgent row once it reads as read in the loaded pages", () => {
    const first = page();
    expect(urgentRow(first, [row()])?.id).toBe("ntf_1");
    expect(urgentRow(first, [row({ read: true })])).toBeNull();
    expect(urgentRow(page({ urgent: null }), [])).toBeNull();
    expect(urgentRow(page({ urgent: row({ read: true }) }), [])).toBeNull();
  });

  it("calls urgent unread, never a request that waits", () => {
    const w = urgentWords(row());
    expect(w.title).toBe("Unread: New booking request");
    expect(w.title).not.toMatch(/waiting/i);
  });
});

describe("rows", () => {
  it("draws each kind as an icon and a word, with a default", () => {
    expect(kindIcon("hire")).toEqual({ icon: "car", word: "Booking" });
    expect(kindIcon("money")).toEqual({ icon: "wallet", word: "Money" });
    expect(kindIcon("doc")).toEqual({ icon: "doc", word: "Document" });
    expect(kindIcon("rate")).toEqual({ icon: "spark", word: "Rating" });
    expect(kindIcon("tips")).toEqual({ icon: "bell", word: "Notice" });
  });

  it("groups by Nairobi day across every loaded page", () => {
    const now = new Date("2026-12-09T10:00:00Z");
    expect(dayGroup("2026-12-08T21:30:00Z", now)).toBe("Today");
    expect(dayGroup("2026-12-08T20:30:00Z", now)).toBe("Yesterday");
    expect(dayGroup("2026-12-01T08:00:00Z", now)).toBe("Earlier");
    const groups = dayGroups([row({ id: "a" }), row({ id: "b", occurred_at: "2026-12-01T08:00:00Z" }), row({ id: "c" })], now);
    expect(groups.map((g) => g.label)).toEqual(["Today", "Earlier"]);
    expect(groups[0]?.rows.map((r) => r.id)).toEqual(["a", "c"]);
  });

  it("says when in Nairobi", () => {
    expect(whenWords("2026-12-09T05:00:00Z")).toBe("9 December 2026, 08:00");
  });

  it("feed foot and empty words", () => {
    expect(feedFoot(30, 40)).toBe("Showing 30 of 40. Notifications are kept for 90 days.");
    expect(feedFoot(3, undefined)).toBe("Showing 3. Notifications are kept for 90 days.");
    expect(feedEmpty("all").title).toBe("Nothing here yet");
    expect(feedEmpty("unread").title).toBe("Nothing unread");
    expect(feedEmpty("money").title).toBe("Nothing in this filter");
  });

  it("an unread row says so in words, links by the API's CTA and can be marked read", () => {
    const html = render(createElement(FeedRow, { row: row(), canMark: true, onOpen: noop, onMarkRead: noop }));
    expect(text(html)).toContain("Unread");
    expect(text(html)).toContain("Booking");
    expect(html).toContain('href="/bookings/bkg_1"');
    expect(text(html)).toContain("Open booking");
    expect(text(html)).toContain("Mark read");
    expectClean(html);
  });

  it("mark read is off when it can't go; a read row without a link has no actions", () => {
    const off = render(createElement(FeedRow, { row: row(), canMark: false, onOpen: noop, onMarkRead: noop }));
    expect(off).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Mark read: New booking request"/);
    const read = render(createElement(FeedRow, { row: noLink(row({ read: true })), canMark: true, onOpen: noop, onMarkRead: noop }));
    expect(text(read)).not.toContain("Mark read");
    expect(text(read)).not.toContain("Unread");
  });
});

describe("where alerts go", () => {
  it("claims SMS only with a verified phone", () => {
    expect(channelWords(PREFS, true)).toContain("by SMS and email");
    expect(channelWords(PREFS, false)).not.toMatch(/by SMS/);
    expect(channelWords(PREFS, false)).toContain("SMS alerts need a verified phone number.");
    expect(channelWords([{ sms: false, email: false }], true)).toBe("Every alert shows here only.");
  });
});

describe("Settings -> Notifications", () => {
  it("sends every category with locked channels on", () => {
    const draft = prefsDraft(PREFS);
    draft.payout = { sms: false, email: false };
    draft.booking = { sms: false, email: true };
    const body = prefsBody(draft, PREFS);
    expect(body.categories.map((c) => c.category)).toEqual(["booking", "payout", "review", "rating"]);
    expect(body.categories.find((c) => c.category === "payout")).toEqual({ category: "payout", sms: true, email: false });
    expect(body.categories.find((c) => c.category === "booking")).toEqual({ category: "booking", sms: false, email: true });
    for (const c of body.categories) expect(Object.keys(c).sort()).toEqual(["category", "email", "sms"]);
  });

  it("is dirty only when a switch moved", () => {
    const base = prefsDraft(PREFS);
    expect(prefsDirty(base, prefsDraft(PREFS))).toBe(false);
    expect(prefsDirty(base, { ...base, rating: { sms: true, email: true } })).toBe(true);
  });

  it("a locked row is always texted only to a verified phone", () => {
    expect(lockedWords(true)).toBe("Always sent by SMS");
    expect(lockedWords(false)).toBe("Verify your phone to get this by SMS");
  });

  it("names each switch on its own", () => {
    expect(switchName("Payout sent", "sms")).toBe("Payout sent, SMS");
    expect(switchName("Payout sent", "email")).toBe("Payout sent, email");
  });

  it("matrix: every switch named, locked ones disabled and described", () => {
    const html = render(
      createElement(AlertMatrix, { rows: PREFS, draft: prefsDraft(PREFS), phoneVerified: true, profileTab: "My profile", online: true, onFlip: noop }),
    );
    expect((html.match(/role="switch"/g) ?? []).length).toBe(PREFS.length * 2);
    expect(html).toContain('aria-label="Payout sent, SMS"');
    expect(html).toContain('aria-label="Hirer rated you, email"');
    expect(html).toMatch(/aria-label="Payout sent, SMS" aria-describedby="m-set-alert-payout-sms-why"/);
    expect(html).toContain('id="m-set-alert-payout-sms-why"');
    expect(html).toMatch(/disabled=""[^>]*aria-label="Payout sent, SMS"/);
    const paySms = html.match(/<input[^>]*aria-label="Payout sent, SMS"[^>]*>/)?.[0] ?? "";
    expect(paySms).toContain('checked=""');
    expect(html).not.toMatch(/disabled=""[^>]*aria-label="Payout sent, email"/);
    expect(text(html)).toContain("Always sent by SMS");
    expect(text(html)).not.toContain("Verify your phone to get this by SMS");
    expectClean(html);
  });

  it("matrix without a verified phone: no SMS promise, a link to verify", () => {
    const html = render(
      createElement(AlertMatrix, { rows: PREFS, draft: prefsDraft(PREFS), phoneVerified: false, profileTab: "Business", online: true, onFlip: noop }),
    );
    expect(text(html)).not.toContain("Always sent by SMS");
    expect(text(html)).toContain("Verify your phone to get this by SMS");
    expect(text(html)).toContain("Verify it on the Business tab");
    expect(html).toContain('href="/settings?tab=business"');
    // A locked SMS switch reads off (nothing is texted); unlocked SMS switches point at the hint.
    const paySms = html.match(/<input[^>]*aria-label="Payout sent, SMS"[^>]*>/)?.[0] ?? "";
    expect(paySms).toContain('aria-label="Payout sent, SMS"');
    expect(paySms).not.toContain('checked=""');
    expect(html).toContain('id="m-set-alerts-sms-hint"');
    expect(html).toMatch(/aria-label="New booking request, SMS" aria-describedby="m-set-alerts-sms-hint"/);
    expect(html).not.toMatch(/aria-label="Hirer rated you, email" aria-describedby/);
    expectClean(html);
  });

  it("matrix offline: every switch off", () => {
    const html = render(
      createElement(AlertMatrix, { rows: PREFS, draft: prefsDraft(PREFS), phoneVerified: true, profileTab: "My profile", online: false, onFlip: noop }),
    );
    expect((html.match(/disabled=""/g) ?? []).length).toBe(PREFS.length * 2);
  });
});
