"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useInboxVersion } from "@/lib/inbox-context";

/** Refreshes the /anfragen server data whenever a realtime change lands. */
export function InboxWatcher() {
  const version = useInboxVersion();
  const router = useRouter();
  const isFirstRun = useRef(true);

  useEffect(() => {
    if (isFirstRun.current) {
      isFirstRun.current = false;
      return;
    }
    router.refresh();
  }, [version, router]);

  return null;
}
