import { formatDistanceToNow } from "date-fns";
import { FolderOpen, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { askConfirm } from "@/persistence/dialogs";
import { listRecent, type RecentEntry, removeRecent } from "@/persistence/working-copy";

const EXAMPLES = [
  { id: "home", label: "Home", hint: "ISP modem, router, switch, AP, clients" },
  { id: "homelab", label: "Homelab", hint: "Rack, hypervisor with guests, NAS, VLANs" },
  { id: "campus", label: "Campus", hint: "~400 devices, 3 buildings" },
] as const;

const loadFileActions = () => import("@/persistence/file-actions");
type FileActions = Awaited<ReturnType<typeof loadFileActions>>;

function RecentDocuments() {
  const [recent, setRecent] = useState<RecentEntry[]>([]);
  useEffect(() => {
    let cancelled = false;
    listRecent().then(
      (list) => !cancelled && setRecent(list),
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const remove = useCallback(async (entry: RecentEntry) => {
    const ok = await askConfirm({
      title: `Remove "${entry.name}"?`,
      description: entry.dirty
        ? "This deletes the browser's copy, including changes that were never saved to a file."
        : "This deletes the browser's copy. A file you saved is not touched.",
      confirmLabel: "Remove",
    });
    if (!ok) return;
    await removeRecent(entry.id);
    setRecent((list) => list.filter((e) => e.id !== entry.id));
  }, []);

  if (recent.length === 0) return null;
  return (
    <div className="space-y-3" data-testid="recent-list">
      <h2 className="text-lg font-medium">Recent documents</h2>
      <ul className="divide-y rounded-md border">
        {recent.map((entry) => (
          <li
            key={entry.id}
            data-testid={`recent-${entry.id}`}
            className="flex items-center gap-2 pr-2"
          >
            <Link
              to={`/edit/${entry.id}`}
              className="flex min-w-0 flex-1 flex-col gap-0.5 p-3 hover:bg-accent"
            >
              <span className="flex items-center gap-2 font-medium">
                <span className="truncate">{entry.name}</span>
                {entry.dirty && (
                  <Badge variant="outline" data-testid={`recent-unsaved-${entry.id}`}>
                    Unsaved
                  </Badge>
                )}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {entry.fileName ? `${entry.fileName} · ` : ""}
                {formatDistanceToNow(new Date(entry.updatedAt), { addSuffix: true })}
              </span>
            </Link>
            <Button
              variant="ghost"
              size="icon-sm"
              data-testid={`recent-remove-${entry.id}`}
              aria-label={`Remove ${entry.name}`}
              onClick={() => void remove(entry)}
            >
              <X aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HomeRoute() {
  const navigate = useNavigate();
  // Kept out of the home bundle but preloaded: the click must reach the file picker
  // synchronously, or WebKit refuses to open it.
  const fileActions = useRef<FileActions | null>(null);
  useEffect(() => {
    let live = true;
    void loadFileActions().then((m) => {
      if (live) fileActions.current = m;
    });
    return () => {
      live = false;
    };
  }, []);
  const openFile = async () => {
    const actions = fileActions.current ?? (await loadFileActions());
    await actions.openFile(navigate);
  };
  return (
    <section className="mx-auto max-w-2xl space-y-8">
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Netstack</h1>
        <p className="text-muted-foreground">
          Document physical and logical network topology. Runs entirely in your browser.
        </p>
        <Button data-testid="new-document" onClick={() => navigate(`/edit/${crypto.randomUUID()}`)}>
          New document
        </Button>{" "}
        <Button variant="outline" data-testid="open-file" onClick={() => void openFile()}>
          <FolderOpen aria-hidden /> Open file
        </Button>
      </div>
      <RecentDocuments />
      <div className="space-y-3">
        <h2 className="text-lg font-medium">Open an example</h2>
        <ul className="grid gap-2 sm:grid-cols-3">
          {EXAMPLES.map((ex) => (
            <li key={ex.id}>
              <Button
                asChild
                variant="outline"
                className="h-auto w-full flex-col items-start gap-1 p-3 text-left whitespace-normal"
              >
                <Link to={`/edit/example-${ex.id}`} data-testid={`open-example-${ex.id}`}>
                  <span className="font-medium">{ex.label}</span>
                  <span className="text-xs font-normal text-muted-foreground">{ex.hint}</span>
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
