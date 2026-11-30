import type { Link } from "@netstack/format";
import { useForm } from "@tanstack/react-form";
import { ArrowLeftRight, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { editorStore, indexDocument, useEditorStore } from "@/store";
import { type Option, Section, SelectRow, TextRow } from "./field-rows";
import {
  CABLE_MEDIA,
  categoriesForMedium,
  type LinkField,
  linkFieldPatch,
  linkFormValues,
  NONE,
  validateLinkField,
} from "./fields";
import { selectDevice } from "./navigation";

const MEDIUM_OPTIONS: Option[] = [
  { value: NONE, label: "No cable specified" },
  ...CABLE_MEDIA.map((m) => ({ value: m, label: m })),
];

function commitLink(linkId: string, field: LinkField, raw: string) {
  const state = editorStore.getState();
  const link = state.doc.links.find((l) => l.id === linkId);
  if (!link) return;
  const patch = linkFieldPatch(link, field, raw);
  if (patch) state.updateLink(linkId, patch);
}

function Endpoint({ side, end }: { side: "A" | "B"; end: Link["a"] }) {
  const doc = useEditorStore((s) => s.doc);
  const index = indexDocument(doc);
  const device = index.devices.get(end.deviceId);
  const port = index.ports.get(`${end.deviceId}\u0000${end.portId}`);
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="w-4 shrink-0 text-xs text-muted-foreground">{side}</span>
      <button
        type="button"
        data-testid={`link-endpoint-${side.toLowerCase()}`}
        className="min-w-0 flex-1 truncate text-left text-sky-400 hover:underline"
        onClick={() => selectDevice(end.deviceId)}
      >
        {device?.name ?? end.deviceId}:{port?.name ?? end.portId}
      </button>
      <span className="shrink-0 text-xs text-muted-foreground">{port?.connector}</span>
    </div>
  );
}

export function LinkForm({ link, isNew }: { link: Link; isNew: boolean }) {
  const values = linkFormValues(link);
  const form = useForm({ defaultValues: values });
  const hasCable = link.cable !== undefined;

  const text = (
    name: Exclude<LinkField, "medium" | "category">,
    label: string,
    opts: { placeholder?: string; multiline?: boolean; mono?: boolean } = {},
  ) => (
    <form.Field
      name={name}
      validators={{ onChange: ({ value }) => validateLinkField(name, value) }}
    >
      {(field) => (
        <TextRow
          field={field}
          label={label}
          docValue={values[name]}
          onCommit={(v) => commitLink(link.id, name, v)}
          testId={`link-${name}`}
          {...opts}
        />
      )}
    </form.Field>
  );

  const categoryOptions: Option[] = [
    { value: NONE, label: "—" },
    ...categoriesForMedium(link.cable?.medium ?? "").map((c) => ({ value: c, label: c })),
  ];
  if (link.cable?.category && !categoryOptions.some((o) => o.value === link.cable?.category)) {
    categoryOptions.push({ value: link.cable.category, label: link.cable.category });
  }

  return (
    <form onSubmit={(e) => e.preventDefault()} data-testid="inspector-link" noValidate>
      <div className="flex items-center gap-2 border-b px-3 py-2.5">
        <div className="min-w-0 flex-1 text-sm font-medium">Cable</div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title="Swap endpoints"
          aria-label="Swap endpoints"
          data-testid="link-swap"
          onClick={() => editorStore.getState().swapLink(link.id)}
        >
          <ArrowLeftRight aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title="Delete (Del)"
          aria-label="Delete cable"
          data-testid="link-delete"
          onClick={() => editorStore.getState().deleteSelection()}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>

      {isNew && (
        <div
          data-testid="new-cable-callout"
          className="flex items-start gap-2 border-b bg-sky-500/10 px-3 py-2 text-xs text-sky-200"
        >
          <span className="flex-1">
            New cable. Defaults were inferred from the port types; adjust them below or keep them
            (Esc).
          </span>
          <button
            type="button"
            data-testid="new-cable-dismiss"
            className="shrink-0 underline"
            onClick={() => editorStore.getState().setNewLink(null)}
          >
            Keep
          </button>
        </div>
      )}

      <Section title="Endpoints">
        <Endpoint side="A" end={link.a} />
        <Endpoint side="B" end={link.b} />
      </Section>

      <Section title="Cable">
        <form.Field name="medium">
          {(field) => (
            <SelectRow
              field={field}
              label="Medium"
              docValue={values.medium}
              options={MEDIUM_OPTIONS}
              onCommit={(v) => commitLink(link.id, "medium", v)}
              testId="link-medium"
            />
          )}
        </form.Field>
        <form.Field name="category">
          {(field) => (
            <SelectRow
              field={field}
              label="Category"
              docValue={values.category}
              options={categoryOptions}
              onCommit={(v) => commitLink(link.id, "category", v)}
              testId="link-category"
              disabled={!hasCable}
            />
          )}
        </form.Field>
        {hasCable ? (
          <>
            {text("lengthM", "Length (m)", { placeholder: "2" })}
            {text("color", "Jacket color", { placeholder: "#3b82f6", mono: true })}
            {text("cableLabel", "Label")}
          </>
        ) : (
          <p className="text-xs text-muted-foreground">Pick a medium to describe the cable.</p>
        )}
      </Section>

      <Section title="Link">
        {text("negotiatedSpeedMbps", "Negotiated speed (Mbps)", { placeholder: "1000" })}
        {text("notes", "Notes", { multiline: true })}
      </Section>
    </form>
  );
}
