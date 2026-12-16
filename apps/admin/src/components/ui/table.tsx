import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * shadcn/ui's table, set to the Portal list spec: fixed layout, 52px
 * rows, one-line cells (nowrap, ellipsis), header row #FAFBFC, hairline
 * rules #F1F2F5, tabular figures. The scroll wrapper is the caller's. The
 * header does not stick: a sticky row inside a clipped, scrollable card
 * ghosted in Chrome, and 12 rows fit a screen anyway.
 */
const Table = React.forwardRef<HTMLTableElement, React.HTMLAttributes<HTMLTableElement>>(({ className, ...props }, ref) => (
  <table ref={ref} className={cn("w-full min-w-[960px] table-fixed caption-bottom border-separate border-spacing-0 text-[13px] text-foreground [font-variant-numeric:tabular-nums]", className)} {...props} />
));
Table.displayName = "Table";

const TableHeader = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(({ className, ...props }, ref) => (
  <thead ref={ref} className={cn(className)} {...props} />
));
TableHeader.displayName = "TableHeader";

const TableBody = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(({ className, ...props }, ref) => (
  <tbody ref={ref} className={cn("outline-none [&_tr:last-child_td]:border-b-0", className)} {...props} />
));
TableBody.displayName = "TableBody";

const TableRow = React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>(({ className, ...props }, ref) => (
  <tr ref={ref} className={cn("group transition-colors", className)} {...props} />
));
TableRow.displayName = "TableRow";

const TableHead = React.forwardRef<HTMLTableCellElement, React.ThHTMLAttributes<HTMLTableCellElement>>(({ className, ...props }, ref) => (
  <th
    ref={ref}
    className={cn(
      "h-10 whitespace-nowrap border-b border-border bg-[#FAFBFC] px-2.5 text-left text-[11px] font-semibold text-muted-foreground first:pl-6 last:pr-6",
      className,
    )}
    {...props}
  />
));
TableHead.displayName = "TableHead";

const TableCell = React.forwardRef<HTMLTableCellElement, React.TdHTMLAttributes<HTMLTableCellElement>>(({ className, ...props }, ref) => (
  <td ref={ref} className={cn("h-11 overflow-hidden text-ellipsis whitespace-nowrap border-b border-[#F1F2F5] px-2.5 align-middle first:pl-6 last:pr-6", className)} {...props} />
));
TableCell.displayName = "TableCell";

export { Table, TableHeader, TableBody, TableHead, TableRow, TableCell };
