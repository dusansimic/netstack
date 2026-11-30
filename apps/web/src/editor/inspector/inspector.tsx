import type { NetstackDocument } from "@netstack/format";
import { useForm } from "@tanstack/react-form";
import { format, formatDistanceToNow, parseISO } from "date-fns";
import { Copy, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { editorStore, getView, useEditorStore } from "@/store";
import { DeviceForm } from "./device-form";
import { Section, TextRow } from "./field-rows";
import { GroupForm } from "./group-form";
import { LinkForm } from "./link-form";
import { LogicalLinkForm } from "./logical-link-form";

function Time({ iso, testId }: { iso: string; testId: string }) {
  const date = parseISO(iso);
  if (Number.isNaN(date.getTime())) return <span>{iso}</span>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time dateTime={iso} data-testid={testId} className="cursor-default">
          {formatDistanceToNow(date, { addSuffix: true })}
        </time>
      </TooltipTrigger>
      <TooltipContent>{format(date, "PPpp")}</TooltipContent>
    </Tooltip>
  );
}

function Stat({ label, value, testId }: { label: string; value: number; testId: string }) {
  return (
    <div className="rounded-md border px-2 py-1.5">
      <div className="text-lg font-semibold leading-none" data-testid={testId}>
        {value}
      </div>
      <div className="mt-1 text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

function DocumentPanel({ doc }: { doc: NetstackDocument }) {
  const meta = doc.document;
  const values = { name: meta.name, description: meta.description ?? "" };
  const form = useForm({ defaultValues: values });
  return (
    <div data-testid="inspector-document">
      <div className="border-b px-3 py-2.5 text-sm font-medium">Document</div>
      <form onSubmit={(e) => e.preventDefault()} noValidate>
        <Section title="Details">
          <form.Field
            name="name"
            validators={{
              onChange: ({ value }) => (value.trim() ? undefined : "Name is required"),
            }}
          >
            {(field) => (
              <TextRow
                field={field}
                label="Name"
                docValue={values.name}
                testId="doc-panel-name"
                onCommit={(v) => {
                  const name = v.trim();
                  if (name && name !== meta.name)
                    editorStore.getState().updateDocumentMeta({ name });
                }}
              />
            )}
          </form.Field>
          <form.Field name="description">
            {(field) => (
              <TextRow
                field={field}
                label="Description"
                multiline
                docValue={values.description}
                testId="doc-panel-description"
                onCommit={(v) => {
                  if (v !== (meta.description ?? ""))
                    editorStore.getState().updateDocumentMeta({ description: v });
                }}
              />
            )}
          </form.Field>
        </Section>
      </form>
      <Section title="Contents">
        <div className="grid grid-cols-3 gap-2">
          <Stat label="devices" value={doc.devices.length} testId="stat-devices" />
          <Stat label="cables" value={doc.links.length} testId="stat-links" />
          <Stat label="logical" value={doc.logicalLinks.length} testId="stat-logical" />
        </div>
      </Section>
      <Section title="History">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          <dt className="text-muted-foreground">Created</dt>
          <dd>
            <Time iso={meta.createdAt} testId="doc-created" />
          </dd>
          <dt className="text-muted-foreground">Updated</dt>
          <dd>
            <Time iso={meta.updatedAt} testId="doc-updated" />
          </dd>
          <dt className="text-muted-foreground">Generator</dt>
          <dd data-testid="doc-generator">
            {meta.generator.name} {meta.generator.version}
          </dd>
          <dt className="text-muted-foreground">Format</dt>
          <dd>{doc.formatVersion}</dd>
        </dl>
      </Section>
    </div>
  );
}

function MultiPanel({
  devices,
  links,
  logical,
  groups,
}: {
  devices: number;
  links: number;
  logical: number;
  groups: number;
}) {
  const total = devices + links + logical + groups;
  const parts = [
    devices > 0 && `${devices} ${devices === 1 ? "device" : "devices"}`,
    links > 0 && `${links} ${links === 1 ? "cable" : "cables"}`,
    logical > 0 && `${logical} logical ${logical === 1 ? "link" : "links"}`,
    groups > 0 && `${groups} ${groups === 1 ? "group" : "groups"}`,
  ].filter(Boolean);
  return (
    <div data-testid="inspector-multi">
      <div className="border-b px-3 py-2.5 text-sm font-medium">{total} items selected</div>
      <Section title="Selection">
        <p className="text-sm text-muted-foreground" data-testid="multi-summary">
          {parts.join(" and ")}
        </p>
        <div className="flex flex-wrap gap-2">
          {devices > 0 && (
            <Button
              variant="outline"
              size="sm"
              data-testid="multi-duplicate"
              onClick={() =>
                editorStore
                  .getState()
                  .duplicateDevices(editorStore.getState().ui.selection.deviceIds)
              }
            >
              <Copy aria-hidden /> Duplicate devices
            </Button>
          )}
          <Button
            variant="destructive"
            size="sm"
            data-testid="multi-delete"
            onClick={() => editorStore.getState().deleteSelection()}
          >
            <Trash2 aria-hidden /> Delete {total} items
          </Button>
        </div>
      </Section>
    </div>
  );
}

export function Inspector() {
  const doc = useEditorStore((s) => s.doc);
  const selection = useEditorStore((s) => s.ui.selection);
  const newLinkId = useEditorStore((s) => s.ui.newLinkId);
  const { deviceIds, linkIds, logicalLinkIds, groupIds } = selection;
  const count = deviceIds.length + linkIds.length + logicalLinkIds.length + groupIds.length;

  let body: React.ReactNode;
  const device = count === 1 ? doc.devices.find((d) => d.id === deviceIds[0]) : undefined;
  const link = count === 1 ? doc.links.find((l) => l.id === linkIds[0]) : undefined;
  const logical =
    count === 1 ? doc.logicalLinks.find((l) => l.id === logicalLinkIds[0]) : undefined;
  const group = count === 1 ? doc.groups.find((g) => g.id === groupIds[0]) : undefined;
  if (device) {
    const display = getView(doc).nodes.find((n) => n.ref === device.id)?.display ?? "faceplate";
    body = <DeviceForm key={device.id} device={device} display={display} />;
  } else if (link) {
    body = <LinkForm key={link.id} link={link} isNew={newLinkId === link.id} />;
  } else if (logical) {
    body = <LogicalLinkForm key={logical.id} link={logical} />;
  } else if (group) {
    body = <GroupForm key={group.id} group={group} />;
  } else if (count > 0) {
    body = (
      <MultiPanel
        devices={deviceIds.length}
        links={linkIds.length}
        logical={logicalLinkIds.length}
        groups={groupIds.length}
      />
    );
  } else {
    body = <DocumentPanel key={doc.document.id} doc={doc} />;
  }
  return <div className="h-full overflow-y-auto overflow-x-hidden">{body}</div>;
}
