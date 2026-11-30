import {
  DEVICE_TYPE_SCHEMA_URL,
  FORMAT_VERSION,
  SCHEMA_URL,
  SEMANTIC_RULES,
  serializeDocument,
} from "@netstack/format";
import deviceTypeSchema from "@netstack/format/schema/device-type.schema.json";
import netstackSchema from "@netstack/format/schema/netstack.schema.json";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { MINIMAL_EXAMPLE } from "@/format-docs/example";
import { buildDocsModel } from "@/format-docs/model";
import { SchemaDocs, Toc } from "@/format-docs/schema-docs";

// Generated at build time from the schema JSON (bundled; no runtime fetch).
const documentModel = buildDocsModel(netstackSchema, "NetstackDocument");
const deviceTypeModel = buildDocsModel(deviceTypeSchema, "DeviceType");
const exampleJson = serializeDocument(MINIMAL_EXAMPLE);

const SCHEMA_PATHS = ["/schema/v1/netstack.schema.json", "/schema/v1/device-type.schema.json"];

export function Component() {
  return (
    <article className="mx-auto max-w-5xl space-y-10 pb-16">
      <header className="space-y-3">
        <h1 className="text-2xl font-semibold">File format</h1>
        <p className="text-muted-foreground">
          Netstack diagrams are saved as portable JSON files with the extension{" "}
          <code className="font-mono">.netstack.json</code>. Everything needed to read a file
          (devices, their resolved ports, links, groups, networks and views) is stored in the file
          itself. Files are validated against a JSON Schema (draft 2020-12) and a set of semantic
          rules.
        </p>
      </header>

      <section aria-labelledby="overview" className="space-y-3">
        <h2 id="overview" className="text-xl font-semibold">
          Overview
        </h2>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
          <dt className="text-muted-foreground">Current format version</dt>
          <dd>
            <code className="font-mono" data-testid="format-version">
              {FORMAT_VERSION}
            </code>
          </dd>
          <dt className="text-muted-foreground">
            <code className="font-mono">$schema</code> to put in files
          </dt>
          <dd>
            <code className="font-mono break-all">{SCHEMA_URL}</code>
          </dd>
          <dt className="text-muted-foreground">Published schemas</dt>
          <dd className="space-y-1">
            {SCHEMA_PATHS.map((p) => (
              <div key={p}>
                <a href={p} className="font-mono text-primary underline underline-offset-2">
                  {p}
                </a>
              </div>
            ))}
            <div className="text-muted-foreground">
              Device template schema id: <code className="font-mono">{DEVICE_TYPE_SCHEMA_URL}</code>
            </div>
          </dd>
        </dl>
        <h3 className="pt-2 text-base font-semibold">Versioning</h3>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>
            <code className="font-mono">formatVersion</code> is a semantic version. A minor version
            is additive and backward compatible: any 1.x.y file is accepted by the 1.x schema.
          </li>
          <li>A major version is a breaking change.</li>
          <li>Files written with an older version are migrated to the current one when opened.</li>
        </ul>
      </section>

      <section aria-labelledby="example" className="space-y-3">
        <h2 id="example" className="text-xl font-semibold">
          Minimal example
        </h2>
        <pre
          className="max-h-96 overflow-auto rounded-md bg-muted p-3 text-xs"
          data-testid="format-example"
        >
          <code>{exampleJson}</code>
        </pre>
      </section>

      <section aria-labelledby="document-schema" className="space-y-4">
        <h2 id="document-schema" className="text-xl font-semibold">
          Document schema
        </h2>
        <p className="text-sm text-muted-foreground">
          Definitions of <code className="font-mono">netstack.schema.json</code>. Types link to
          their definition.
        </p>
        <Toc model={documentModel} label="Document definitions" />
        <SchemaDocs model={documentModel} prefix="doc" />
      </section>

      <section aria-labelledby="device-type-schema" className="space-y-4">
        <h2 id="device-type-schema" className="text-xl font-semibold">
          Device type schema
        </h2>
        <p className="text-sm text-muted-foreground">
          Catalog entries (device templates) in{" "}
          <code className="font-mono">device-type.schema.json</code>; they reuse definitions of the
          document schema.
        </p>
        <SchemaDocs model={deviceTypeModel} prefix="dt" />
      </section>

      <section aria-labelledby="semantic-rules" className="space-y-3">
        <h2 id="semantic-rules" className="text-xl font-semibold">
          Semantic validation rules
        </h2>
        <p className="text-sm text-muted-foreground">
          Checked after the schema passes. Errors make a file invalid for the editor; warnings and
          infos are shown in the problems panel.
        </p>
        <Table data-testid="format-rules">
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>Severity</TableHead>
              <TableHead>Rule</TableHead>
              <TableHead className="min-w-64">Description</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {SEMANTIC_RULES.map((r) => (
              <TableRow key={r.code}>
                <TableCell className="align-top font-mono text-xs">{r.code}</TableCell>
                <TableCell className="align-top">
                  <Badge variant={r.severity === "error" ? "destructive" : "secondary"}>
                    {r.severity}
                  </Badge>
                </TableCell>
                <TableCell className="align-top whitespace-normal">{r.title}</TableCell>
                <TableCell className="align-top whitespace-normal">{r.description}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </article>
  );
}
