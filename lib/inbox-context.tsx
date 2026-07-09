"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { toast } from "sonner";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser-client";
import { serviceLabelFor } from "@/lib/domain/services";

type InboxContextValue = {
  pendingCount: number;
  /** Bumped on every realtime change so pages can react (e.g. router.refresh()). */
  version: number;
};

const InboxContext = createContext<InboxContextValue>({
  pendingCount: 0,
  version: 0,
});

type BookingRow = {
  status?: string;
  service_type?: string;
  license_plate?: string;
};

export function InboxProvider({
  initialPendingCount,
  children,
}: {
  initialPendingCount: number;
  children: React.ReactNode;
}) {
  const [pendingCount, setPendingCount] = useState(initialPendingCount);
  const [version, setVersion] = useState(0);
  const [syncedInitialCount, setSyncedInitialCount] = useState(
    initialPendingCount
  );

  if (initialPendingCount !== syncedInitialCount) {
    setSyncedInitialCount(initialPendingCount);
    setPendingCount(initialPendingCount);
  }

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    const channel = supabase
      .channel("booking_requests_changes")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "booking_requests" },
        (payload) => {
          const row = payload.new as BookingRow;
          setVersion((v) => v + 1);
          if (row.status !== "neu") return;
          setPendingCount((c) => c + 1);
          toast.info(
            `Neue Online-Anfrage: ${serviceLabelFor(row.service_type ?? "")}, ${row.license_plate ?? ""}`
          );
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "booking_requests" },
        (payload) => {
          const oldRow = payload.old as BookingRow;
          const newRow = payload.new as BookingRow;
          setVersion((v) => v + 1);
          if (oldRow.status === "neu" && newRow.status !== "neu") {
            setPendingCount((c) => Math.max(0, c - 1));
          } else if (oldRow.status !== "neu" && newRow.status === "neu") {
            setPendingCount((c) => c + 1);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  return (
    <InboxContext.Provider value={{ pendingCount, version }}>
      {children}
    </InboxContext.Provider>
  );
}

export function useInboxCount() {
  return useContext(InboxContext).pendingCount;
}

export function useInboxVersion() {
  return useContext(InboxContext).version;
}
