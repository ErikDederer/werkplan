"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { retryNotificationAction } from "@/lib/actions/notifications";

export function RetryButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      className="gap-1.5"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await retryNotificationAction(id);
          if (r.ok) {
            toast.success("Wird erneut gesendet.");
            router.refresh();
          } else toast.error(r.message);
        })
      }
    >
      <RotateCcw className="size-3.5" aria-hidden />
      Erneut senden
    </Button>
  );
}
