import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { InputIssue } from "./model";

/** Select value that stands for "nothing" (Radix items cannot have an empty value). */
export const NONE = "none";

/**
 * A single-line input for table cells. Writes (`onCommit`) on blur or Enter only; Escape restores
 * the document value. An `error` issue keeps the draft out of the document, a `warning` is shown
 * but still committed. The draft follows `value` (undo, redo) unless the user is typing in it.
 */
export function CellInput({
  value,
  onCommit,
  check,
  testId,
  placeholder,
  mono = false,
  className,
  onEnter,
  ariaLabel,
  live = false,
}: {
  value: string;
  onCommit: (draft: string) => void;
  check?: (draft: string) => InputIssue | undefined;
  testId: string;
  placeholder?: string;
  mono?: boolean;
  className?: string;
  /** Enter pressed (after commit), with the typed text; the add rows use it to add the row. */
  onEnter?: (draft: string) => void;
  ariaLabel: string;
  /**
   * The input mirrors `value` and reports every keystroke through `onCommit` (state of an add
   * row), instead of keeping a draft that is written on blur.
   */
  live?: boolean;
}) {
  const [localDraft, setDraft] = useState(value);
  const draft = live ? value : localDraft;
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (document.activeElement !== ref.current) setDraft(value);
  }, [value]);
  const issue = check?.(draft);
  const commit = () => {
    if (live) return;
    if (issue?.level === "error") {
      setDraft(value);
      return;
    }
    if (draft !== value) onCommit(draft);
  };
  return (
    <Input
      ref={ref}
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel}
      data-testid={testId}
      data-issue={issue?.level}
      aria-invalid={issue?.level === "error" ? true : undefined}
      title={issue?.message}
      className={cn(
        "h-7 px-1.5 text-xs md:text-xs",
        mono && "font-mono",
        issue?.level === "warning" && "border-amber-500/70",
        className,
      )}
      onChange={(e) => (live ? onCommit(e.target.value) : setDraft(e.target.value))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (!live && issue?.level !== "error" && draft !== value) onCommit(draft);
          onEnter?.(draft);
        } else if (e.key === "Escape") {
          // Escape closes the dialog only when the draft is untouched.
          if (!live && draft !== value) {
            e.stopPropagation();
            setDraft(value);
          }
        }
      }}
    />
  );
}

export interface PickOption {
  value: string;
  label: string;
}

/** A compact select whose first option is "none" (value {@link NONE}); `value` undefined shows none. */
export function PickSelect({
  value,
  options,
  onChange,
  testId,
  ariaLabel,
  noneLabel = "—",
  disabled,
  className,
}: {
  value: string | undefined;
  options: readonly PickOption[];
  onChange: (value: string | undefined) => void;
  testId: string;
  ariaLabel: string;
  noneLabel?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Select
      value={value ?? NONE}
      {...(disabled !== undefined ? { disabled } : {})}
      onValueChange={(v) => onChange(v === NONE ? undefined : v)}
    >
      <SelectTrigger
        size="sm"
        aria-label={ariaLabel}
        data-testid={testId}
        className={cn("w-full min-w-0 px-1.5 text-xs", className)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{noneLabel}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
