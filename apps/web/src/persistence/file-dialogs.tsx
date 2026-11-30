import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { dialogStore, useDialogs } from "./dialogs";
import { capErrors } from "./helpers";

function OpenFailureDialog() {
  const failure = useDialogs((s) => s.openFailure);
  const { shown, hidden } = capErrors(failure?.errors ?? []);
  return (
    <Dialog
      open={failure !== null}
      onOpenChange={(open) => {
        if (!open) dialogStore.setState({ openFailure: null });
      }}
    >
      <DialogContent data-testid="open-error-dialog" className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Could not open {failure?.fileName}</DialogTitle>
          <DialogDescription>
            {failure?.parseError
              ? "The file is not valid JSON."
              : "The file does not match the Netstack document format. Your current document was not changed."}
          </DialogDescription>
        </DialogHeader>
        {failure?.parseError && (
          <p className="rounded-md bg-muted p-3 font-mono text-xs" data-testid="open-error-parse">
            {failure.parseError}
          </p>
        )}
        {shown.length > 0 && (
          <ul
            className="max-h-72 space-y-2 overflow-y-auto rounded-md bg-muted p-3 text-xs"
            data-testid="open-error-list"
          >
            {shown.map((e) => (
              <li key={`${e.pointer}\u0000${e.message}`}>
                <code className="font-mono text-muted-foreground">{e.pointer || "/"}</code>{" "}
                {e.message}
              </li>
            ))}
            {hidden > 0 && <li className="text-muted-foreground">+{hidden} more</li>}
          </ul>
        )}
        <DialogFooter>
          <Button onClick={() => dialogStore.setState({ openFailure: null })}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ConfirmDialog() {
  const request = useDialogs((s) => s.confirm);
  const answer = (confirmed: boolean) => {
    request?.resolve(confirmed);
    dialogStore.setState({ confirm: null });
  };
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && answer(false)}>
      <DialogContent data-testid="confirm-dialog">
        <DialogHeader>
          <DialogTitle>{request?.title}</DialogTitle>
          <DialogDescription>{request?.description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" data-testid="confirm-cancel" onClick={() => answer(false)}>
            Cancel
          </Button>
          <Button variant="destructive" data-testid="confirm-ok" onClick={() => answer(true)}>
            {request?.confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Dialogs raised by file actions; mounted once in the app shell. */
export function FileDialogs() {
  return (
    <>
      <OpenFailureDialog />
      <ConfirmDialog />
    </>
  );
}
