import { useReactFlow } from "@xyflow/react";
import { ChevronDown, Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { editorStore, useEditorStore } from "@/store";
import { exportCableSchedule } from "@/tables/export";
import { exportImage, exportJson, type ImageFormat } from "./export";

export function ExportMenu() {
  const { getNodes } = useReactFlow();
  const empty = useEditorStore((s) => s.doc.devices.length === 0);
  const [busy, setBusy] = useState(false);

  const run = async (task: () => Promise<void> | void) => {
    if (busy) return;
    setBusy(true);
    try {
      await task();
    } catch (error) {
      toast.error(`Export failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const image = (format: ImageFormat) =>
    run(() => exportImage(format, getNodes(), editorStore.getState().doc.document.name));

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          data-testid="toolbar-export"
          disabled={busy || empty}
          title={empty ? "Nothing to export" : undefined}
        >
          <Download aria-hidden /> Export <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem data-testid="export-png" disabled={busy} onSelect={() => image("png")}>
          PNG image
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="export-svg" disabled={busy} onSelect={() => image("svg")}>
          SVG image
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="export-json"
          disabled={busy}
          onSelect={() => run(() => exportJson(editorStore.getState().doc))}
        >
          Netstack JSON
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="export-cables-csv"
          disabled={busy}
          onSelect={() => run(() => exportCableSchedule(editorStore.getState().doc))}
        >
          Cable schedule (CSV)
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
