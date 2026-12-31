import { useEffect, useState } from "react";
import { dayRangeWords, nairobiYmd, nairobiYmdPlus } from "../../../lib/orders-view.js";
import { DateRangePanel, type DatePreset, type TableFilter } from "./DataTable.js";
import { useDebounced, type TableParams } from "./usePagedTable.js";

/**
 * The pieces every Portal list on `DataTable` shares (2026-12-16): the
 * search box that reaches the URL once typing pauses, and a from-to day
 * filter with the same three presets. Built first for Bookings, then
 * lifted here for Services, Payouts and Merchants.
 */

/** Today, the next 7 days and the last 30 days, as Nairobi days. */
export function datePresets(): DatePreset[] {
  const today = nairobiYmd();
  return [
    { key: "today", label: "Today", from: today, to: today },
    { key: "next7", label: "Next 7 days", from: today, to: nairobiYmdPlus(7) },
    { key: "last30", label: "Last 30 days", from: nairobiYmdPlus(-30), to: today },
  ];
}

/** Past-only presets, for a date that is always behind us (when a run was cut, when a merchant joined). */
export function pastPresets(): DatePreset[] {
  const today = nairobiYmd();
  return [
    { key: "today", label: "Today", from: today, to: today },
    { key: "last7", label: "Last 7 days", from: nairobiYmdPlus(-7), to: today },
    { key: "last30", label: "Last 30 days", from: nairobiYmdPlus(-30), to: today },
  ];
}

/** A filter's words: the preset's name when the range is one, else the days. */
export function rangeTag(from: string, to: string, all: DatePreset[]): string | null {
  const hit = all.find((pr) => pr.from === from && pr.to === to);
  return hit ? hit.label.toLowerCase() : dayRangeWords(from, to);
}

/** One from-to day filter over two URL keys. */
export function dateRangeFilter<F extends string>(
  params: Pick<TableParams<F, string, string>, "values" | "setMany">,
  key: string,
  label: string,
  from: F,
  to: F,
  presets: DatePreset[],
): TableFilter {
  const v = params.values;
  const patch = (a: string, b: string): Partial<Record<F, string>> => {
    const out: Partial<Record<F, string>> = {};
    out[from] = a;
    out[to] = b;
    return out;
  };
  return {
    key,
    label,
    value: rangeTag(v[from], v[to], presets),
    onClear: () => params.setMany(patch("", "")),
    panel: (close) => (
      <DateRangePanel
        from={v[from]}
        to={v[to]}
        presets={presets}
        onApply={(a, b) => {
          params.setMany(patch(a, b));
          close();
        }}
      />
    ),
  };
}

/**
 * The search box's text. It types freely; the URL (and the API) get it
 * once typing pauses and it is 2+ characters. Reset empties the box too.
 */
export function useSearchBox<F extends string>(params: Pick<TableParams<F, string, string>, "values" | "set">, key: F): [string, (next: string) => void] {
  const current = params.values[key];
  const [text, setText] = useState(current);
  const settled = useDebounced(text).trim();
  useEffect(() => {
    const next = settled.length >= 2 ? settled : "";
    if (next !== current) params.set(key, next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);
  useEffect(() => {
    if (current !== text.trim() && !(current === "" && text.trim().length < 2)) setText(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);
  return [text, setText];
}
