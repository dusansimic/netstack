import type { DeviceType } from "@netstack/format";
import { Check, Copy, Download, ExternalLink } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatSpeed } from "@/tables/model";
import { FaceplatePreview } from "./faceplate-preview";
import {
  connectorLabel,
  entryDownload,
  formFactorLabel,
  netboxProvenance,
  poeLabel,
  portPoeLabel,
  portSummary,
  provenanceNotes,
  safeSourceUrl,
  vendorOf,
} from "./model";

function downloadEntry(t: DeviceType) {
  const { filename, text } = entryDownload(t);
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function CopyId({ catalogId }: { catalogId: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      data-testid="catalog-copy-id"
      onClick={() => {
        void navigator.clipboard?.writeText(catalogId).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? <Check /> : <Copy />}
      {copied ? "Copied" : "Copy catalog id"}
    </Button>
  );
}

const CAPABILITY_LABELS: [keyof NonNullable<DeviceType["capabilities"]>, string][] = [
  ["managed", "Managed"],
  ["layer3", "Layer 3"],
  ["wireless", "Wireless"],
  ["controller", "Controller"],
  ["nvr", "NVR"],
];

function Detail({ template: t }: { template: DeviceType }) {
  const source = safeSourceUrl(t);
  const netbox = netboxProvenance(t);
  const notes = provenanceNotes(t);
  const caps = CAPABILITY_LABELS.filter(([key]) => t.capabilities?.[key]);
  const poe = poeLabel(t);
  const groupOf = new Map<string, string>();
  for (const g of t.portGroups) for (const id of g.portIds) groupOf.set(id, g.label ?? g.id);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pb-6">
      <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Vendor</dt>
        <dd>{vendorOf(t)}</dd>
        {t.model && (
          <>
            <dt className="text-muted-foreground">Model</dt>
            <dd>{t.model}</dd>
          </>
        )}
        {t.partNumber && (
          <>
            <dt className="text-muted-foreground">Part number</dt>
            <dd className="font-mono">{t.partNumber}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Category</dt>
        <dd>{t.category}</dd>
        <dt className="text-muted-foreground">Form factor</dt>
        <dd>{formFactorLabel(t) || "—"}</dd>
        <dt className="text-muted-foreground">Ports</dt>
        <dd>{portSummary(t)}</dd>
        {poe && (
          <>
            <dt className="text-muted-foreground">PoE budget</dt>
            <dd>{poe}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Catalog id</dt>
        <dd className="font-mono break-all" data-testid="catalog-detail-id">
          {t.catalogId}
        </dd>
        <dt className="text-muted-foreground">Version</dt>
        <dd className="font-mono">{t.version}</dd>
      </dl>

      {(caps.length > 0 || (t.tags?.length ?? 0) > 0) && (
        <div className="flex flex-wrap gap-1.5" data-testid="catalog-capabilities">
          {caps.map(([key, label]) => (
            <Badge key={key}>{label}</Badge>
          ))}
          {t.tags?.map((tag) => (
            <Badge key={tag} variant="outline">
              {tag}
            </Badge>
          ))}
        </div>
      )}

      <section aria-label="Faceplate" className="space-y-2">
        <h3 className="text-sm font-semibold">Faceplate</h3>
        <div className="overflow-x-auto rounded-md border bg-background p-3">
          <FaceplatePreview device={t} />
        </div>
      </section>

      <section aria-label="Ports" className="space-y-2">
        <h3 className="text-sm font-semibold">Ports</h3>
        <Table data-testid="catalog-ports">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Label</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Speeds</TableHead>
              <TableHead>PoE</TableHead>
              <TableHead>Group</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {t.ports.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="font-mono text-xs">{p.name}</TableCell>
                <TableCell>{p.label ?? ""}</TableCell>
                <TableCell>{connectorLabel(p.connector)}</TableCell>
                <TableCell>{p.speedsMbps?.map(formatSpeed).join(", ") ?? ""}</TableCell>
                <TableCell>{portPoeLabel(p)}</TableCell>
                <TableCell className="text-muted-foreground">{groupOf.get(p.id) ?? ""}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section aria-label="Source" className="space-y-1 text-sm">
        {source ? (
          <a
            href={source}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="catalog-source-link"
            className="inline-flex items-center gap-1 text-primary underline underline-offset-2"
          >
            Source: {new URL(source).hostname}
            <ExternalLink className="size-3.5" aria-hidden />
          </a>
        ) : (
          <p className="text-muted-foreground">No source link.</p>
        )}
        {netbox && (
          <p className="text-muted-foreground" data-testid="catalog-netbox-credit">
            Data: NetBox devicetype-library (CC0)
          </p>
        )}
        {notes && <p className="text-muted-foreground">{notes}</p>}
      </section>

      <div className="flex flex-wrap gap-2">
        <CopyId catalogId={t.catalogId} />
        <Button
          variant="outline"
          size="sm"
          data-testid="catalog-download"
          onClick={() => downloadEntry(t)}
        >
          <Download />
          Download JSON
        </Button>
      </div>
    </div>
  );
}

export function CatalogDetailSheet({
  template,
  onClose,
}: {
  template: DeviceType | undefined;
  onClose: () => void;
}) {
  return (
    <Sheet open={template !== undefined} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="data-[side=right]:sm:max-w-2xl" data-testid="catalog-detail">
        <SheetHeader>
          <SheetTitle>{template?.name ?? "Device"}</SheetTitle>
          <SheetDescription>{template?.description ?? "Device catalog entry"}</SheetDescription>
        </SheetHeader>
        {template && <Detail template={template} />}
      </SheetContent>
    </Sheet>
  );
}
