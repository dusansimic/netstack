import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { DocSection, DocsModel } from "./model";
import { TypeView } from "./type-expr";

function Section({ section, prefix }: { section: DocSection; prefix: string }) {
  const headingId = `${section.id}-title`;
  return (
    <section
      id={section.id}
      data-testid={`format-def-${section.name}`}
      aria-labelledby={headingId}
      className="scroll-mt-20 space-y-3 border-t pt-6"
    >
      <h3 id={headingId} className="text-lg font-semibold">
        <a href={`#${section.id}`} className="font-mono hover:underline">
          {section.name}
        </a>
      </h3>
      {section.description && (
        <p className="text-sm text-muted-foreground">{section.description}</p>
      )}
      {section.type && (
        <p className="text-sm">
          <span className="text-muted-foreground">Type: </span>
          <TypeView type={section.type} />
        </p>
      )}
      {section.constraints.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Constraints">
          {section.constraints.map((c) => (
            <li key={c}>
              <Badge variant="secondary" className="font-mono">
                {c}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {section.rows.length > 0 && (
        <Table data-testid={`${prefix}-table-${section.name}`}>
          <TableHeader>
            <TableRow>
              <TableHead>Property</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Required</TableHead>
              <TableHead className="min-w-64">Description</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {section.rows.map((row) => (
              <TableRow key={row.name}>
                <TableCell className="align-top font-mono text-xs font-medium">
                  {row.name}
                </TableCell>
                <TableCell className="align-top whitespace-normal">
                  <TypeView type={row.type} />
                  {row.constraints.length > 0 && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      {row.constraints.join(" · ")}
                    </div>
                  )}
                </TableCell>
                <TableCell className="align-top">{row.required ? "yes" : "no"}</TableCell>
                <TableCell className="align-top whitespace-normal">{row.description}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {Object.entries(section.extras).map(([key, value]) => (
        <div key={key} className="text-sm">
          <span className="text-muted-foreground">
            <code className="font-mono">{key}</code> (raw):
          </span>
          <pre className="mt-1 overflow-x-auto rounded-md bg-muted p-3 text-xs">
            <code>{JSON.stringify(value, null, 2)}</code>
          </pre>
        </div>
      ))}
    </section>
  );
}

export function SchemaDocs({ model, prefix }: { model: DocsModel; prefix: string }) {
  return (
    <div className="space-y-6">
      {model.sections.map((s) => (
        <Section key={s.id} section={s} prefix={prefix} />
      ))}
    </div>
  );
}

export function Toc({ model, label }: { model: DocsModel; label: string }) {
  return (
    <nav aria-label={label} className="text-sm">
      <ul className="flex flex-wrap gap-x-3 gap-y-1">
        {model.sections.map((s) => (
          <li key={s.id}>
            <a href={`#${s.id}`} className="font-mono text-primary hover:underline">
              {s.name}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
