import type { DeviceType } from "@netstack/format";
import { useMemo } from "react";
import { HEADER_H, layoutFaceplate, PAD, type PortPlacement } from "@/canvas/faceplate";
import { cn } from "@/lib/utils";

const SCALE = 1.6;

function portClass(placement: PortPlacement, poe: string | undefined, selected: boolean): string {
  if (selected) return "fill-primary/40 stroke-primary";
  if (poe === "pse") return "fill-amber-400/20 stroke-amber-400";
  if (poe === "pd") return "fill-sky-400/20 stroke-sky-400";
  if (placement.shape === "sfp" || placement.shape === "qsfp") {
    return "fill-emerald-400/15 stroke-emerald-400";
  }
  return "fill-foreground/10 stroke-foreground/60";
}

/**
 * Static SVG faceplate of a device type, laid out by the same geometry as the canvas nodes.
 * Port labels (or names) are drawn inside short connectors; every port has a tooltip.
 */
export function FaceplatePreview({
  device,
  selectedPortIds,
  className,
}: {
  device: Pick<DeviceType, "ports" | "portGroups">;
  /** Ports drawn highlighted (for example the ports a change maps onto). */
  selectedPortIds?: ReadonlySet<string>;
  className?: string;
}) {
  const plate = useMemo(() => layoutFaceplate(device, "faceplate", new Set()), [device]);
  const ports = useMemo(() => new Map(device.ports.map((p) => [p.id, p])), [device]);
  if (plate.ports.length === 0) {
    return <p className="text-sm text-muted-foreground">No ports on the faceplate.</p>;
  }
  const top = HEADER_H;
  const height = plate.height - top;
  const multiFace = plate.bands.length > 1;
  return (
    <svg
      role="img"
      aria-label={`Faceplate with ${plate.ports.length} ports`}
      data-testid="faceplate-preview"
      viewBox={`0 ${top} ${plate.width} ${height}`}
      width={plate.width * SCALE}
      height={height * SCALE}
      className={cn("h-auto max-w-full", className)}
    >
      {plate.bands.map((band) => (
        <g key={band.face}>
          <rect
            x={1}
            y={band.top + 0.5}
            width={plate.width - 2}
            height={band.height - 1}
            rx={3}
            className="fill-muted/40 stroke-border"
          />
          {multiFace && (
            <text
              x={PAD}
              y={band.top + 9}
              className="fill-muted-foreground text-[7px] uppercase tracking-wide"
            >
              {band.face}
            </text>
          )}
        </g>
      ))}
      {plate.ports.map((pl) => {
        const port = ports.get(pl.portId);
        const text = port?.label ?? port?.name ?? "";
        const round = pl.shape === "round";
        return (
          <g key={pl.portId} data-port-id={pl.portId} data-testid={`faceplate-port-${pl.portId}`}>
            <title>
              {port ? `${port.name}${port.label ? ` (${port.label})` : ""}` : pl.portId}
            </title>
            {round ? (
              <circle
                cx={pl.cx}
                cy={pl.cy}
                r={pl.w / 2}
                strokeWidth={1}
                className={portClass(pl, port?.poe?.role, selectedPortIds?.has(pl.portId) ?? false)}
              />
            ) : (
              <rect
                x={pl.cx - pl.w / 2}
                y={pl.cy - pl.h / 2}
                width={pl.w}
                height={pl.h}
                rx={2}
                strokeWidth={1}
                className={portClass(pl, port?.poe?.role, selectedPortIds?.has(pl.portId) ?? false)}
              />
            )}
            {text.length > 0 && text.length <= 2 && !round && (
              <text
                x={pl.cx}
                y={pl.cy + 2.4}
                textAnchor="middle"
                className="pointer-events-none fill-foreground text-[6.5px]"
              >
                {text}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
