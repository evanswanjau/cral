import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DayPicker, type DayPickerProps } from "react-day-picker";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

/** shadcn/ui's calendar on react-day-picker v9, in the Portal's colours. */
function Calendar({ className, classNames, showOutsideDays = true, ...props }: DayPickerProps): JSX.Element {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn("relative p-1", className)}
      classNames={{
        months: "flex flex-col sm:flex-row gap-4",
        month: "space-y-2",
        month_caption: "flex h-7 items-center justify-center max-[899px]:h-11",
        caption_label: "text-[13px] font-semibold",
        nav: "absolute inset-x-1 top-1 z-10 flex h-7 max-[899px]:h-11 items-center justify-between",
        button_previous: cn(buttonVariants({ variant: "outline" }), "h-6 w-6 max-[899px]:h-11 max-[899px]:w-11 p-0 opacity-70 hover:opacity-100"),
        button_next: cn(buttonVariants({ variant: "outline" }), "h-6 w-6 max-[899px]:h-11 max-[899px]:w-11 p-0 opacity-70 hover:opacity-100"),
        month_grid: "w-full border-collapse",
        weekdays: "flex",
        weekday: "text-muted-foreground w-8 max-[899px]:w-11 font-medium text-[10px] uppercase",
        week: "flex w-full mt-0.5",
        day: "h-8 w-8 max-[899px]:h-11 max-[899px]:w-11 text-center text-[13px] p-0 relative focus-within:relative focus-within:z-20",
        day_button: cn(buttonVariants({ variant: "ghost" }), "h-8 w-8 max-[899px]:h-11 max-[899px]:w-11 p-0 font-medium aria-selected:opacity-100"),
        range_start: "rounded-l-md bg-[#EEF1FF]",
        range_end: "rounded-r-md bg-[#EEF1FF]",
        selected: "[&>button]:bg-primary [&>button]:text-primary-foreground [&>button]:hover:bg-primary",
        range_middle: "bg-[#EEF1FF] [&>button]:bg-transparent [&>button]:text-foreground",
        today: "[&>button]:font-bold [&>button]:text-primary",
        outside: "text-muted-foreground opacity-50",
        disabled: "text-muted-foreground opacity-50",
        hidden: "invisible",
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) => (orientation === "left" ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />),
      }}
      {...props}
    />
  );
}
Calendar.displayName = "Calendar";

export { Calendar };
