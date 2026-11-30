import type { Device, RackFace } from "@netstack/format";
import { useEffect, useId, useRef, useState } from "react";
import { dropNodesFrom, sizesFrom } from "@/canvas/drop";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { editorStore, useEditorStore } from "@/store";
import { Section } from "./field-rows";

const NONE = "none";

function Row({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

function ChoiceRow({
  label,
  value,
  options,
  onChange,
  testId,
  disabled,
}: {
  disabled?: boolean;
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  testId: string;
}) {
  const id = useId();
  return (
    <Row label={label} id={id}>
      <Select value={value} onValueChange={onChange} {...(disabled ? { disabled } : {})}>
        <SelectTrigger id={id} data-testid={testId} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Row>
  );
}

/** A whole-number input that commits on blur / Enter and follows the document otherwise. */
function NumberRow({
  label,
  value,
  onCommit,
  testId,
}: {
  label: string;
  value: number;
  onCommit: (n: number) => void;
  testId: string;
}) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(String(value));
  useEffect(() => {
    if (document.activeElement !== ref.current) setText(String(value));
  }, [value]);
  const commit = () => {
    const n = Number(text);
    if (text.trim() !== "" && Number.isInteger(n) && n >= 1) onCommit(n);
    else setText(String(value));
  };
  return (
    <Row label={label} id={id}>
      <Input
        id={id}
        ref={ref}
        inputMode="numeric"
        value={text}
        data-testid={testId}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === "Escape") {
            e.stopPropagation();
            setText(String(value));
          }
        }}
      />
    </Row>
  );
}

/** Group, rack placement and host of a device. Does not move the node on the canvas. */
export function PlacementSection({ device }: { device: Device }) {
  const doc = useEditorStore((s) => s.doc);
  const problems = useEditorStore((s) => s.ui.problems);
  const hostName = device.hostId
    ? doc.devices.find((d) => d.id === device.hostId)?.name
    : undefined;
  const plain = doc.groups.filter((g) => g.kind !== "rack");
  const racks = doc.groups.filter((g) => g.kind === "rack");
  const hints = problems.filter((p) => p.code === "SEM105" && p.entityIds.includes(device.id));

  const hosted = device.hostId !== undefined;
  const rack = device.rack;

  return (
    <Section title="Placement">
      <ChoiceRow
        label="Group"
        value={device.groupId ?? NONE}
        options={[
          { value: NONE, label: "— none —" },
          ...plain.map((g) => ({ value: g.id, label: g.name })),
        ]}
        onChange={(v) => editorStore.getState().setDeviceGroup(device.id, v === NONE ? null : v)}
        disabled={hosted}
        testId="device-placement-group"
      />
      <ChoiceRow
        label="Rack"
        value={rack?.groupId ?? NONE}
        options={[
          { value: NONE, label: "— none —" },
          ...racks.map((g) => ({ value: g.id, label: g.name })),
        ]}
        onChange={(v) =>
          editorStore.getState().setDeviceRack(device.id, { groupId: v === NONE ? null : v })
        }
        disabled={hosted}
        testId="device-rack-group"
      />
      {rack && (
        <div className="grid grid-cols-3 gap-2">
          <NumberRow
            label="Start U"
            value={rack.uStart}
            testId="device-rack-ustart"
            onCommit={(n) => editorStore.getState().setDeviceRack(device.id, { uStart: n })}
          />
          <NumberRow
            label="Height U"
            value={rack.uHeight}
            testId="device-rack-uheight"
            onCommit={(n) => editorStore.getState().setDeviceRack(device.id, { uHeight: n })}
          />
          <ChoiceRow
            label="Face"
            value={rack.face}
            options={[
              { value: "front", label: "front" },
              { value: "rear", label: "rear" },
            ]}
            onChange={(v) =>
              editorStore.getState().setDeviceRack(device.id, { face: v as RackFace })
            }
            testId="device-rack-face"
          />
        </div>
      )}
      {hints.map((p) => (
        <p
          key={`${p.code}:${p.message}`}
          role="alert"
          data-testid="device-rack-hint"
          className="text-xs text-amber-400"
        >
          {p.message}
        </p>
      ))}
      {device.hostId && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span data-testid="device-host">
            <span className="text-xs text-muted-foreground">Host </span>
            {hostName ?? device.hostId}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="device-detach"
            onClick={() => {
              const s = editorStore.getState();
              s.detachFromHost(device.id, sizesFrom(dropNodesFrom(s.flow.nodes)));
            }}
          >
            Detach from host
          </Button>
        </div>
      )}
    </Section>
  );
}
