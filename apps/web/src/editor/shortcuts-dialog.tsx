import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SHORTCUT_DOCS } from "./shortcuts";

const isMac = () => typeof navigator !== "undefined" && /mac|iphone|ipad/i.test(navigator.platform);

function Keys({ keys }: { keys: string }) {
  const mod = isMac() ? "⌘" : "Ctrl";
  return (
    <span className="flex flex-wrap gap-1">
      {keys.split(" / ").map((alt) => (
        <span key={alt} className="flex gap-0.5">
          {alt.split("+").map((k) => (
            <kbd
              key={k}
              className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
            >
              {k === "Mod" ? mod : k}
            </kbd>
          ))}
        </span>
      ))}
    </span>
  );
}

export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="shortcuts-dialog">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            Shortcuts are ignored while you type in a text field.
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-2 text-sm">
          {SHORTCUT_DOCS.map((s) => (
            <div key={`${s.keys}-${s.description}`} className="contents">
              <dt>{s.description}</dt>
              <dd>
                <Keys keys={s.keys} />
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
