import type { LogicalLink } from "@netstack/format";
import { useForm } from "@tanstack/react-form";
import { Trash2 } from "lucide-react";
import { LOGICAL_KINDS } from "@/canvas/logical-style";
import { Button } from "@/components/ui/button";
import { editorStore, linksBetween, useEditorStore } from "@/store";
import { showsMembers, showsProtocol } from "../logical";
import { type Option, Section, SelectRow, TextRow } from "./field-rows";
import {
  interfacePatch,
  kindPatch,
  type LogicalPatch,
  labelPatch,
  NO_NETWORK,
  networkPatch,
  protocolPatch,
  toggleMemberPatch,
} from "./logical-fields";
import { selectDevice } from "./navigation";

const update = (id: string, make: (link: LogicalLink) => LogicalPatch | null) => {
  const state = editorStore.getState();
  const link = state.doc.logicalLinks.find((l) => l.id === id);
  if (!link) return;
  const patch = make(link);
  if (patch) state.updateLogicalLink(id, patch);
};

function EndpointRow({ link, index }: { link: LogicalLink; index: number }) {
  const end = link.endpoints[index];
  const device = useEditorStore((s) => s.doc.devices.find((d) => d.id === end?.deviceId));
  const value = end?.interfaceName ?? "";
  const form = useForm({ defaultValues: { name: value } });
  if (!end) return null;
  return (
    <div className="space-y-1">
      <button
        type="button"
        data-testid={`logical-endpoint-${index}`}
        className="block max-w-full truncate text-left text-sm text-sky-400 hover:underline"
        onClick={() => selectDevice(end.deviceId)}
      >
        {device?.name ?? end.deviceId}
      </button>
      <form.Field name="name">
        {(field) => (
          <TextRow
            field={field}
            label="Interface name"
            docValue={value}
            placeholder="wg0"
            mono
            testId={`logical-interface-${index}`}
            onCommit={(v) => update(link.id, (l) => interfacePatch(l, index, v))}
          />
        )}
      </form.Field>
    </div>
  );
}

function MemberLinks({ link }: { link: LogicalLink }) {
  const doc = useEditorStore((s) => s.doc);
  const [first, second] = link.endpoints;
  const candidates = linksBetween(doc, first.deviceId, second.deviceId);
  const portName = (deviceId: string, portId: string) =>
    doc.devices.find((d) => d.id === deviceId)?.ports.find((p) => p.id === portId)?.name ?? portId;
  // Members that no longer connect these two devices stay listed so they can be removed.
  const ids = new Set(candidates.map((l) => l.id));
  const stray = (link.memberLinkIds ?? []).filter((id) => !ids.has(id));
  if (candidates.length === 0 && stray.length === 0) {
    return <p className="text-xs text-muted-foreground">No cables between these devices.</p>;
  }
  return (
    <div className="space-y-1" data-testid="logical-members">
      {candidates.map((l) => {
        const checked = link.memberLinkIds?.includes(l.id) ?? false;
        return (
          <label key={l.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              data-testid={`logical-member-${l.id}`}
              checked={checked}
              onChange={(e) =>
                update(link.id, (cur) => toggleMemberPatch(cur, l.id, e.target.checked))
              }
            />
            {portName(l.a.deviceId, l.a.portId)} ↔ {portName(l.b.deviceId, l.b.portId)}
          </label>
        );
      })}
      {stray.map((id) => (
        <label key={id} className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked
            data-testid={`logical-member-${id}`}
            onChange={() => update(link.id, (cur) => toggleMemberPatch(cur, id, false))}
          />
          {id}
        </label>
      ))}
    </div>
  );
}

export function LogicalLinkForm({ link }: { link: LogicalLink }) {
  const networks = useEditorStore((s) => s.doc.networks);
  const protocol = typeof link.properties?.protocol === "string" ? link.properties.protocol : "";
  const values = {
    kind: link.kind as string,
    label: link.label ?? "",
    protocol,
    networkId: link.networkId ?? NO_NETWORK,
  };
  const form = useForm({ defaultValues: values });

  const kindOptions: Option[] = LOGICAL_KINDS.map((k) => ({ value: k, label: k }));
  if (!kindOptions.some((o) => o.value === link.kind)) {
    kindOptions.push({ value: link.kind, label: link.kind });
  }
  const networkOptions: Option[] = [
    { value: NO_NETWORK, label: "—" },
    ...networks.map((n) => ({ value: n.id, label: n.name })),
  ];
  if (link.networkId && !networks.some((n) => n.id === link.networkId)) {
    networkOptions.push({ value: link.networkId, label: link.networkId });
  }

  return (
    <form onSubmit={(e) => e.preventDefault()} data-testid="inspector-logical" noValidate>
      <div className="flex items-center gap-2 border-b px-3 py-2.5">
        <div className="min-w-0 flex-1 text-sm font-medium">Logical link</div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title="Delete (Del)"
          aria-label="Delete logical link"
          data-testid="logical-delete"
          onClick={() => editorStore.getState().removeLogicalLinks([link.id])}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>

      <Section title="Link">
        <form.Field name="kind">
          {(field) => (
            <SelectRow
              field={field}
              label="Kind"
              docValue={link.kind}
              options={kindOptions}
              onCommit={(v) => update(link.id, (l) => kindPatch(l, v))}
              testId="logical-link-kind"
            />
          )}
        </form.Field>
        <form.Field name="label">
          {(field) => (
            <TextRow
              field={field}
              label="Label"
              docValue={values.label}
              testId="logical-link-label"
              onCommit={(v) => update(link.id, (l) => labelPatch(l, v))}
            />
          )}
        </form.Field>
        {showsProtocol(link.kind) && (
          <form.Field name="protocol">
            {(field) => (
              <TextRow
                field={field}
                label="Protocol"
                docValue={values.protocol}
                placeholder="wireguard"
                testId="logical-link-protocol"
                onCommit={(v) => update(link.id, (l) => protocolPatch(l, v))}
              />
            )}
          </form.Field>
        )}
      </Section>

      <Section title="Endpoints">
        {link.endpoints.map((e, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: endpoints have no id of their own
          <EndpointRow key={`${e.deviceId}-${i}`} link={link} index={i} />
        ))}
      </Section>

      {showsMembers(link.kind) && (
        <Section title="Member links">
          <MemberLinks link={link} />
        </Section>
      )}

      <Section title="Network">
        <form.Field name="networkId">
          {(field) => (
            <SelectRow
              field={field}
              label="Network"
              docValue={values.networkId}
              options={networkOptions}
              onCommit={(v) => update(link.id, (l) => networkPatch(l, v))}
              testId="logical-link-network"
            />
          )}
        </form.Field>
      </Section>
    </form>
  );
}
