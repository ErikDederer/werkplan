"use client";

import { useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  EXAMPLE_HSN_TSN,
  isValidHsn,
  isValidTsn,
  lookupVehicleByHsnTsn,
} from "@/lib/domain/vehicle-lookup";

const DECODE_DELAY_MS = 300;

export function HsnTsnLookup({
  hsn,
  tsn,
  onHsnChange,
  onTsnChange,
  onDecoded,
}: {
  hsn: string;
  tsn: string;
  onHsnChange: (value: string) => void;
  onTsnChange: (value: string) => void;
  onDecoded: (result: { make: string; model: string }) => void;
}) {
  const [isDecoding, setIsDecoding] = useState(false);
  const [status, setStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const canDecode = isValidHsn(hsn) && isValidTsn(tsn) && !isDecoding;

  function handleDecode() {
    if (!canDecode) return;
    setIsDecoding(true);
    setStatus(null);

    setTimeout(() => {
      const result = lookupVehicleByHsnTsn(hsn, tsn);
      if (result) {
        onDecoded(result);
        setStatus({
          type: "success",
          message: `Erkannt: ${result.make} ${result.model}`,
        });
      } else {
        setStatus({
          type: "error",
          message:
            "Schlüsselnummer nicht erkannt. Bitte Marke und Modell manuell eingeben.",
        });
      }
      setIsDecoding(false);
    }, DECODE_DELAY_MS);
  }

  return (
    <div className="rounded-lg border border-dashed p-3">
      <p className="text-xs font-medium text-muted-foreground">
        Schnell ausfüllen per KBA-Schlüsselnummer (Fahrzeugschein Feld
        2.1 / 2.2)
      </p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor="vehicleHsn" className="text-xs text-muted-foreground">
            HSN:
          </Label>
          <Input
            id="vehicleHsn"
            value={hsn}
            onChange={(e) => onHsnChange(e.target.value)}
            placeholder={EXAMPLE_HSN_TSN.hsn}
            maxLength={4}
            inputMode="numeric"
            className="w-20 font-mono uppercase"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="vehicleTsn" className="text-xs text-muted-foreground">
            TSN:
          </Label>
          <Input
            id="vehicleTsn"
            value={tsn}
            onChange={(e) => onTsnChange(e.target.value)}
            placeholder={EXAMPLE_HSN_TSN.tsn}
            maxLength={3}
            className="w-20 font-mono uppercase"
          />
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="gap-1.5"
          disabled={!canDecode}
          onClick={handleDecode}
        >
          {isDecoding ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Search className="size-3.5" />
          )}
          Fahrzeug ermitteln
        </Button>
      </div>
      {status && (
        <p
          role="status"
          className={`mt-2 text-xs font-medium ${
            status.type === "success" ? "text-primary" : "text-destructive"
          }`}
        >
          {status.message}
        </p>
      )}
    </div>
  );
}
