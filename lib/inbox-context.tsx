"use client";
import { createContext, useContext, useEffect } from "react";
import { useRouter } from "next/navigation";

const InboxContext = createContext({ pendingCount: 0 });

/** Refresh through authenticated server rendering; no public database subscription. */
export function InboxProvider({ initialPendingCount, children }: {
  initialPendingCount: number;
  children: React.ReactNode;
}) {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") router.refresh(); };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [router]);
  return <InboxContext.Provider value={{ pendingCount: initialPendingCount }}>{children}</InboxContext.Provider>;
}
export function useInboxCount() { return useContext(InboxContext).pendingCount; }
