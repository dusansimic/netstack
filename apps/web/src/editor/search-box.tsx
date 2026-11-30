import { Search } from "lucide-react";
import { forwardRef, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { hitKey, type SearchHit, searchDocument, useEditorStore } from "@/store";
import { activateHit } from "./inspector/navigation";

/** Device / port search (Ctrl+F). Enter picks the highlighted hit: select it and center on it. */
export const SearchBox = forwardRef<HTMLInputElement>(function SearchBox(_, ref) {
  const doc = useEditorStore((s) => s.doc);
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  const hits = useMemo(() => searchDocument(doc, query), [doc, query]);
  const open = focused && query.trim() !== "";

  const pick = (hit: SearchHit | undefined, input: HTMLInputElement) => {
    if (!hit) return;
    activateHit(hit);
    setQuery("");
    input.blur();
  };

  return (
    <div className="relative">
      <Search
        className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
      <Input
        ref={ref}
        role="combobox"
        aria-expanded={open}
        aria-controls="search-results"
        aria-label="Search devices, networks and addresses"
        data-testid="search-input"
        placeholder="Search…  Ctrl+F"
        autoComplete="off"
        className="h-8 w-56 pl-7"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, hits.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(hits[active], e.currentTarget);
          } else if (e.key === "Escape") {
            e.preventDefault();
            setQuery("");
            e.currentTarget.blur();
          }
        }}
      />
      {open && (
        <div
          id="search-results"
          role="listbox"
          data-testid="search-results"
          className="absolute top-full right-0 z-50 mt-1 max-h-72 w-72 overflow-y-auto rounded-md border bg-popover p-1 text-sm shadow-md"
        >
          {hits.length === 0 && <div className="px-2 py-1.5 text-muted-foreground">No matches</div>}
          {hits.map((hit, i) => (
            // Keyboard use goes through the combobox input (arrows + Enter), as in the ARIA pattern.
            // biome-ignore lint/a11y/useKeyWithClickEvents: see above
            <div
              key={hitKey(hit)}
              role="option"
              tabIndex={-1}
              aria-selected={i === active}
              data-testid="search-hit"
              data-hit-kind={hit.kind}
              className={cn(
                "flex cursor-pointer items-baseline gap-2 rounded px-2 py-1",
                i === active && "bg-accent",
              )}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => {
                activateHit(hit);
                setQuery("");
                (document.activeElement as HTMLElement | null)?.blur();
              }}
            >
              <span className="truncate font-medium">{hit.label}</span>
              <span className="ml-auto shrink-0 truncate text-xs text-muted-foreground">
                {hit.detail}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

export const focusSearch = (input: HTMLInputElement | null) => {
  input?.focus();
  input?.select();
};
