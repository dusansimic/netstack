import type { TypeExpr } from "./model";

const lit = (v: unknown) => JSON.stringify(v);

export function TypeView({ type }: { type: TypeExpr }) {
  switch (type.kind) {
    case "text":
      return <code className="font-mono text-xs">{type.text}</code>;
    case "ref":
      return (
        <a href={type.href} className="font-mono text-xs text-primary underline underline-offset-2">
          {type.name}
        </a>
      );
    case "array":
      return (
        <span>
          <TypeView type={type.item} />
          <code className="font-mono text-xs">[]</code>
        </span>
      );
    case "map":
      return (
        <span>
          map of <TypeView type={type.value} />
        </span>
      );
    case "const":
      return (
        <span>
          const <code className="font-mono text-xs">{lit(type.value)}</code>
        </span>
      );
    case "enum":
      return (
        <span className="inline-flex flex-wrap gap-1">
          {type.values.map((v) => (
            <code key={lit(v)} className="rounded bg-muted px-1 font-mono text-xs">
              {lit(v)}
            </code>
          ))}
        </span>
      );
    case "union":
      return (
        <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
          {type.items.map((t, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static, never reordered
            <span key={i} className="inline-flex items-center gap-1.5">
              {i > 0 && <span className="text-muted-foreground">|</span>}
              <TypeView type={t} />
            </span>
          ))}
        </span>
      );
    case "raw":
      return <code className="font-mono text-xs break-all">{JSON.stringify(type.json)}</code>;
  }
}
