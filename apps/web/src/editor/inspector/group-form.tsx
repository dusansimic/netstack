import type { Group, GroupKind } from "@netstack/format";
import { useForm } from "@tanstack/react-form";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { editorStore, useEditorStore } from "@/store";
import { type Option, Section, SelectRow, TextRow } from "./field-rows";
import {
  GROUP_KINDS,
  groupContents,
  groupNamePatch,
  groupTextPatch,
  heightUPatch,
  validateHeightU,
} from "./group-fields";

function kindOptions(current: string): Option[] {
  const known: string[] = [...GROUP_KINDS];
  if (!known.includes(current)) known.unshift(current);
  return known.map((k) => ({ value: k, label: k }));
}

const update = (id: string, patch: ReturnType<typeof groupNamePatch>) => {
  if (patch) editorStore.getState().updateGroup(id, patch);
};

export function GroupForm({ group }: { group: Group }) {
  const values = {
    name: group.name,
    kind: group.kind as string,
    heightU: group.heightU === undefined ? "" : String(group.heightU),
    address: group.address ?? "",
    notes: group.notes ?? "",
  };
  const form = useForm({ defaultValues: values });
  const doc = useEditorStore((s) => s.doc);
  const parent = group.parentId ? doc.groups.find((g) => g.id === group.parentId) : undefined;
  const contents = groupContents(doc, group.id);

  return (
    <form onSubmit={(e) => e.preventDefault()} data-testid="inspector-group" noValidate>
      <div className="flex items-center gap-2 border-b px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{group.name}</div>
          <div className="text-xs text-muted-foreground">Group · {group.kind}</div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title="Delete group, keep its contents (Del)"
          aria-label="Delete group"
          data-testid="group-delete"
          onClick={() => editorStore.getState().removeGroups([group.id])}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>

      <Section title="General">
        <form.Field
          name="name"
          validators={{ onChange: ({ value }) => (value.trim() ? undefined : "Name is required") }}
        >
          {(field) => (
            <TextRow
              field={field}
              label="Name"
              docValue={values.name}
              testId="group-name"
              onCommit={(v) => update(group.id, groupNamePatch(group, v))}
            />
          )}
        </form.Field>
        <form.Field name="kind">
          {(field) => (
            <SelectRow
              field={field}
              label="Kind"
              docValue={values.kind}
              options={kindOptions(group.kind)}
              onCommit={(v) => editorStore.getState().changeGroupKind(group.id, v as GroupKind)}
              testId="group-kind"
            />
          )}
        </form.Field>
        {group.kind === "rack" && (
          <form.Field
            name="heightU"
            validators={{ onChange: ({ value }) => validateHeightU(value) }}
          >
            {(field) => (
              <TextRow
                field={field}
                label="Height (U)"
                docValue={values.heightU}
                testId="group-height-u"
                onCommit={(v) => update(group.id, heightUPatch(group, v))}
              />
            )}
          </form.Field>
        )}
        <form.Field name="address">
          {(field) => (
            <TextRow
              field={field}
              label="Address"
              docValue={values.address}
              testId="group-address"
              onCommit={(v) => update(group.id, groupTextPatch(group, "address", v))}
            />
          )}
        </form.Field>
      </Section>

      <Section title="Notes">
        <form.Field name="notes">
          {(field) => (
            <TextRow
              field={field}
              label="Notes"
              multiline
              docValue={values.notes}
              testId="group-notes"
              onCommit={(v) => update(group.id, groupTextPatch(group, "notes", v))}
            />
          )}
        </form.Field>
      </Section>

      <Section title="Structure">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          <dt className="text-muted-foreground">Parent</dt>
          <dd data-testid="group-parent">{parent ? parent.name : "—"}</dd>
          <dt className="text-muted-foreground">Contents</dt>
          <dd data-testid="group-contents">
            {contents.devices} {contents.devices === 1 ? "device" : "devices"}, {contents.groups}{" "}
            {contents.groups === 1 ? "group" : "groups"}
          </dd>
        </dl>
      </Section>
    </form>
  );
}
