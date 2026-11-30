import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { editorStore, useEditorStore } from "@/store";

/** Asks before a drag takes hosted devices out of their host (`ui.pendingDetach`). Mount once. */
export function DetachDialog() {
  const pending = useEditorStore((s) => s.ui.pendingDetach);
  const devices = useEditorStore((s) => s.doc.devices);
  const name = (id: string) => devices.find((d) => d.id === id)?.name ?? id;
  const leaving = pending?.moves.filter((m) => m.leavesHost !== undefined) ?? [];
  const first = leaving[0];
  const title = first
    ? leaving.length === 1
      ? `Detach ${name(first.id)} from ${name(first.leavesHost ?? "")}?`
      : `Detach ${leaving.length} devices from their hosts?`
    : "Detach from host?";
  return (
    <Dialog
      open={pending !== null}
      onOpenChange={(o) => {
        if (!o) editorStore.getState().cancelDetach();
      }}
    >
      <DialogContent data-testid="detach-dialog" className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            The device stops being hosted: it is no longer drawn inside its host and its host
            reference is removed.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            data-testid="detach-cancel"
            onClick={() => editorStore.getState().cancelDetach()}
          >
            Cancel
          </Button>
          <Button
            type="button"
            data-testid="detach-confirm"
            onClick={() => editorStore.getState().confirmDetach()}
          >
            Detach
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
