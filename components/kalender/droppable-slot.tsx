"use client";

import { useDroppable } from "@dnd-kit/core";
import { cn } from "@/lib/utils";

export function DroppableSlot({
  id,
  children,
}: {
  id: string;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "min-h-9 space-y-1 rounded-md border border-transparent p-0.5 transition-colors",
        isOver && "border-primary/50 bg-primary/5"
      )}
    >
      {children}
    </div>
  );
}
