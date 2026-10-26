"use client";

import { useMemo, useState } from "react";
import { Globe, Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ServiceDialog } from "@/components/leistungen/service-dialog";
import { formatDuration, formatPriceRange } from "@/lib/domain/format";
import { BAY_TYPE_LABELS, SERVICE_CATEGORY_LABELS } from "@/lib/domain/labels";
import type { Service, ServiceCategory } from "@/lib/repositories/types";
import { cn } from "@/lib/utils";

export function ServicesView({ services }: { services: Service[] }) {
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Service | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = services.filter(
      (s) => !q || s.nameDe.toLowerCase().includes(q) || s.nameEn.toLowerCase().includes(q)
    );
    const order = Object.keys(SERVICE_CATEGORY_LABELS) as ServiceCategory[];
    return order
      .map((category) => ({ category, items: filtered.filter((s) => s.category === category) }))
      .filter((g) => g.items.length > 0);
  }, [services, search]);

  function openEditor(service: Service | null) {
    setEditing(service);
    setDialogOpen(true);
  }

  return (
    <div className="p-4 sm:p-6">
      <div className="mb-2 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold">Leistungen</h1>
          <p className="max-w-prose text-sm text-muted-foreground">
            Der Katalog ist die einzige Quelle für Online-Buchung, AI-Assistent und
            Kostenvoranschläge — der Assistent nennt nur Leistungen und Preise von hier.
          </p>
        </div>
        <Button size="sm" className="gap-1.5" onClick={() => openEditor(null)}>
          <Plus className="size-4" />
          Neue Leistung
        </Button>
      </div>

      <Input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Leistung suchen…"
        className="my-4 w-full sm:w-64"
        aria-label="Leistung suchen"
      />

      <div className="space-y-6">
        {grouped.map(({ category, items }) => (
          <section key={category} aria-labelledby={`cat-${category}`}>
            <h2
              id={`cat-${category}`}
              className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              {SERVICE_CATEGORY_LABELS[category]}
            </h2>
            <ul className="divide-y rounded-lg border">
              {items.map((s) => (
                <li
                  key={s.id}
                  className={cn(
                    "flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:gap-4",
                    !s.active && "opacity-60"
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {s.nameDe}
                      {!s.active && (
                        <Badge variant="outline" className="ml-2 align-middle">
                          inaktiv
                        </Badge>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">{s.nameEn}</p>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:flex sm:items-center sm:gap-5">
                    <div>
                      <dt className="sr-only">Dauer</dt>
                      <dd className="tabular-nums">
                        {formatDuration(s.durationMinutes)}
                        {s.bufferMinutes > 0 && (
                          <span className="text-muted-foreground"> +{s.bufferMinutes}</span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="sr-only">Preis</dt>
                      <dd className="font-medium tabular-nums">
                        {formatPriceRange(s.priceMinCents, s.priceMaxCents)}
                      </dd>
                    </div>
                    <div>
                      <dt className="sr-only">Arbeitsplatz</dt>
                      <dd className="text-muted-foreground">
                        {s.requiredBayType ? BAY_TYPE_LABELS[s.requiredBayType] : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="sr-only">Qualifikation</dt>
                      <dd>
                        {s.requiredSkill ? (
                          <Badge variant="secondary">{s.requiredSkill}</Badge>
                        ) : (
                          <span className="text-muted-foreground">alle</span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="sr-only">Online buchbar</dt>
                      <dd>
                        {s.onlineBookable ? (
                          <span className="flex items-center gap-1 text-xs text-muted-foreground">
                            <Globe className="size-3.5" aria-hidden />
                            online
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">nur intern</span>
                        )}
                      </dd>
                    </div>
                  </dl>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="self-start sm:self-center"
                    onClick={() => openEditor(s)}
                    aria-label={`${s.nameDe} bearbeiten`}
                  >
                    <Pencil className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {grouped.length === 0 && (
          <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
            Keine Leistung gefunden.
          </p>
        )}
      </div>

      <ServiceDialog service={editing} open={dialogOpen} onOpenChange={setDialogOpen} />
    </div>
  );
}
