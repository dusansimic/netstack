import { useForm } from "@tanstack/react-form";
import { LOGICAL_KINDS } from "@/canvas/logical-style";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { editorStore, linksBetween, type PendingLogical, useEditorStore } from "@/store";
import {
  buildLogicalLink,
  type LogicalFormValues,
  PROTOCOLS,
  showsMembers,
  showsProtocol,
} from "./logical";

function LogicalForm({ pending }: { pending: PendingLogical }) {
  const doc = useEditorStore((s) => s.doc);
  const name = (id: string) => doc.devices.find((d) => d.id === id)?.name ?? id;
  const members = linksBetween(doc, pending.a, pending.b);
  const portName = (deviceId: string, portId: string) =>
    doc.devices.find((d) => d.id === deviceId)?.ports.find((p) => p.id === portId)?.name ?? portId;
  const defaults: LogicalFormValues = {
    kind: "vpn",
    protocol: "",
    label: "",
    interfaceA: "",
    interfaceB: "",
    memberLinkIds: [],
  };
  const form = useForm({
    defaultValues: defaults,
    onSubmit: ({ value }) => {
      const s = editorStore.getState();
      const id = s.addLogicalLink(buildLogicalLink(pending.a, pending.b, value));
      s.cancelLogical();
      if (id) s.select({ deviceIds: [], linkIds: [], logicalLinkIds: [id], groupIds: [] });
    },
  });

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
    >
      <DialogHeader>
        <DialogTitle>Logical link</DialogTitle>
        <DialogDescription data-testid="logical-endpoints">
          {name(pending.a)} ↔ {name(pending.b)}
        </DialogDescription>
      </DialogHeader>
      <div className="my-4 space-y-3">
        <form.Field name="kind">
          {(field) => (
            <div className="space-y-1">
              <Label htmlFor="logical-kind" className="text-xs text-muted-foreground">
                Kind
              </Label>
              <Select value={field.state.value} onValueChange={(v) => field.handleChange(v)}>
                <SelectTrigger id="logical-kind" data-testid="logical-kind" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LOGICAL_KINDS.map((k) => (
                    <SelectItem key={k} value={k} data-testid={`logical-kind-${k}`}>
                      {k}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </form.Field>

        <form.Subscribe selector={(s) => s.values.kind}>
          {(kind) =>
            showsProtocol(kind) && (
              <form.Field name="protocol">
                {(field) => (
                  <div className="space-y-1">
                    <Label htmlFor="logical-protocol" className="text-xs text-muted-foreground">
                      Protocol
                    </Label>
                    <Input
                      id="logical-protocol"
                      data-testid="logical-protocol"
                      list="logical-protocols"
                      autoComplete="off"
                      placeholder="wireguard"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                    <datalist id="logical-protocols">
                      {PROTOCOLS.map((p) => (
                        <option key={p} value={p} />
                      ))}
                    </datalist>
                  </div>
                )}
              </form.Field>
            )
          }
        </form.Subscribe>

        <form.Field name="label">
          {(field) => (
            <div className="space-y-1">
              <Label htmlFor="logical-label" className="text-xs text-muted-foreground">
                Label (optional)
              </Label>
              <Input
                id="logical-label"
                data-testid="logical-label"
                autoComplete="off"
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
              />
            </div>
          )}
        </form.Field>

        <form.Subscribe selector={(s) => s.values.kind}>
          {(kind) =>
            showsMembers(kind) && (
              <form.Field name="memberLinkIds">
                {(field) => (
                  <fieldset className="space-y-1" data-testid="logical-members">
                    <legend className="text-xs text-muted-foreground">Member links</legend>
                    {members.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No cables between these devices yet.
                      </p>
                    ) : (
                      members.map((l) => {
                        const checked = field.state.value.includes(l.id);
                        return (
                          <label key={l.id} className="flex items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              data-testid={`logical-member-${l.id}`}
                              checked={checked}
                              onChange={() =>
                                field.handleChange(
                                  checked
                                    ? field.state.value.filter((id) => id !== l.id)
                                    : [...field.state.value, l.id],
                                )
                              }
                            />
                            {portName(l.a.deviceId, l.a.portId)} ↔{" "}
                            {portName(l.b.deviceId, l.b.portId)}
                          </label>
                        );
                      })
                    )}
                  </fieldset>
                )}
              </form.Field>
            )
          }
        </form.Subscribe>

        <div className="grid grid-cols-2 gap-3">
          {(["interfaceA", "interfaceB"] as const).map((fieldName) => (
            <form.Field key={fieldName} name={fieldName}>
              {(field) => {
                const device = name(fieldName === "interfaceA" ? pending.a : pending.b);
                return (
                  <div className="space-y-1">
                    <Label
                      htmlFor={`logical-${fieldName}`}
                      className="truncate text-xs text-muted-foreground"
                    >
                      Interface on {device}
                    </Label>
                    <Input
                      id={`logical-${fieldName}`}
                      data-testid={`logical-${fieldName}`}
                      autoComplete="off"
                      placeholder="wg0"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </div>
                );
              }}
            </form.Field>
          ))}
        </div>
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          data-testid="logical-cancel"
          onClick={() => editorStore.getState().cancelLogical()}
        >
          Cancel
        </Button>
        <Button type="submit" data-testid="logical-confirm">
          Create link
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Collects kind and details of a logical link drawn on the canvas (`ui.pendingLogical`). Mount once. */
export function LogicalLinkDialog() {
  const pending = useEditorStore((s) => s.ui.pendingLogical);
  return (
    <Dialog
      open={pending !== null}
      onOpenChange={(o) => {
        if (!o) editorStore.getState().cancelLogical();
      }}
    >
      <DialogContent data-testid="logical-dialog" className="sm:max-w-md">
        {pending && <LogicalForm key={`${pending.a}:${pending.b}`} pending={pending} />}
      </DialogContent>
    </Dialog>
  );
}
