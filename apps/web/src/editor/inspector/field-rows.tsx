import type { AnyFieldApi } from "@tanstack/react-form";
import { useEffect, useId, useRef } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2.5 border-b px-3 py-3 last:border-b-0">
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function FieldShell({
  id,
  label,
  error,
  testId,
  children,
}: {
  id: string;
  label: string;
  error: string | undefined;
  testId: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
      {error && (
        <p role="alert" data-testid={`${testId}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * A text field bound to a TanStack Form field that writes to the document only on commit
 * (blur, or Enter for single-line fields), never per keystroke. `docValue` is what the document
 * currently holds; the field follows it (undo, redo) unless the user is typing in it.
 * Esc restores the document value.
 */
export function TextRow({
  field,
  label,
  docValue,
  onCommit,
  testId,
  multiline = false,
  placeholder,
  mono = false,
}: {
  field: AnyFieldApi;
  label: string;
  docValue: string;
  onCommit: (value: string) => void;
  testId: string;
  multiline?: boolean;
  placeholder?: string;
  mono?: boolean;
}) {
  const id = useId();
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const value = field.state.value as string;

  // biome-ignore lint/correctness/useExhaustiveDependencies: follows the document only
  useEffect(() => {
    if (document.activeElement !== ref.current && field.state.value !== docValue) {
      field.setValue(docValue);
    }
  }, [docValue]);

  const error = field.state.meta.isBlurred ? (field.state.meta.errors[0] as string) : undefined;
  const common = {
    id,
    ref,
    value,
    placeholder,
    "data-testid": testId,
    "aria-invalid": error ? true : undefined,
    className: mono ? "font-mono text-xs" : undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) =>
      field.handleChange(e.target.value),
    onBlur: () => {
      field.handleBlur();
      onCommit(field.state.value as string);
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement & HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !multiline) {
        e.preventDefault();
        e.currentTarget.blur();
      } else if (e.key === "Escape") {
        e.stopPropagation();
        field.setValue(docValue);
      }
    },
  } as const;

  return (
    <FieldShell id={id} label={label} error={error} testId={testId}>
      {multiline ? <Textarea {...common} rows={3} /> : <Input {...common} />}
    </FieldShell>
  );
}

export interface Option {
  value: string;
  label: string;
}

/** A select that commits on change. `docValue` is the current document value. */
export function SelectRow({
  field,
  label,
  docValue,
  options,
  onCommit,
  testId,
  disabled,
}: {
  field: AnyFieldApi;
  label: string;
  docValue: string;
  options: readonly Option[];
  onCommit: (value: string) => void;
  testId: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} error={undefined} testId={testId}>
      <Select
        value={docValue}
        {...(disabled !== undefined ? { disabled } : {})}
        onValueChange={(v) => {
          field.handleChange(v);
          onCommit(v);
        }}
      >
        <SelectTrigger id={id} data-testid={testId} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FieldShell>
  );
}
