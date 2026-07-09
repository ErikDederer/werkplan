"use client";

import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addDaysISO, formatWeekRangeLabel, mondayOf, todayISO } from "@/lib/domain/calendar";

export function WeekNav({
  mondayISO,
  basePath,
}: {
  mondayISO: string;
  basePath: string;
}) {
  const router = useRouter();

  function goTo(nextMonday: string) {
    router.push(`${basePath}?start=${nextMonday}`);
  }

  return (
    <div className="flex items-center gap-2">
      <Button
        variant="outline"
        size="icon"
        className="size-8"
        onClick={() => goTo(addDaysISO(mondayISO, -7))}
        aria-label="Vorherige Woche"
      >
        <ChevronLeft className="size-4" />
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() => goTo(mondayOf(todayISO()))}
      >
        Heute
      </Button>
      <Button
        variant="outline"
        size="icon"
        className="size-8"
        onClick={() => goTo(addDaysISO(mondayISO, 7))}
        aria-label="Nächste Woche"
      >
        <ChevronRight className="size-4" />
      </Button>
      <p className="ml-1 text-sm font-medium">
        {formatWeekRangeLabel(mondayISO)}
      </p>
    </div>
  );
}
