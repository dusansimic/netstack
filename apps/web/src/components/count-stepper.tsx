import { Minus, Plus } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export interface CountStepperProps {
  /** Accessible name, e.g. "RJ45 ports". */
  label: string;
  value: number;
  min: number;
  max: number;
  /** Called with a clamped value that differs from `value` (+/-, blur, Enter). */
  onCommit: (value: number) => void;
  /** Called after Enter with the clamped value (committed first). */
  onSubmit?: (value: number) => void;
  /** Explains why "-" is disabled at `min` (shown as a tooltip). */
  decBlockedReason?: string | undefined;
  testIds: { input: string; dec: string; inc: string };
  autoFocus?: boolean;
}

/** − / number / + control. Typing is free; the value is clamped and committed on blur or Enter. */
export function CountStepper({
  label,
  value,
  min,
  max,
  onCommit,
  onSubmit,
  decBlockedReason,
  testIds,
  autoFocus,
}: CountStepperProps) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  const resolve = (): number => {
    const n = Number.parseInt(draft, 10);
    return clamp(Number.isFinite(n) ? n : value, min, max);
  };
  const commit = (n: number) => {
    setDraft(String(n));
    if (n !== value) onCommit(n);
  };

  const decDisabled = value <= min;
  const dec = (
    <Button
      type="button"
      variant="outline"
      size="icon-sm"
      aria-label={`Decrease ${label}`}
      data-testid={testIds.dec}
      disabled={decDisabled}
      onClick={() => commit(clamp(value - 1, min, max))}
    >
      <Minus aria-hidden />
    </Button>
  );

  return (
    <div className="flex items-center gap-1">
      {decDisabled && decBlockedReason ? (
        <Tooltip>
          <TooltipTrigger asChild>
            {/* A disabled button fires no pointer events, so the span carries the tooltip. */}
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users must reach the tooltip */}
            <span className="inline-flex" tabIndex={0} data-testid={`${testIds.dec}-blocked`}>
              {dec}
            </span>
          </TooltipTrigger>
          <TooltipContent data-testid={`${testIds.dec}-tooltip`}>{decBlockedReason}</TooltipContent>
        </Tooltip>
      ) : (
        dec
      )}
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        autoFocus={autoFocus}
        aria-label={label}
        data-testid={testIds.input}
        className="h-7 w-14 px-1 text-center tabular-nums"
        value={draft}
        onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, ""))}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => commit(resolve())}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            const n = resolve();
            commit(n);
            onSubmit?.(n);
          } else if (e.key === "Escape") {
            setDraft(String(value));
          }
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label={`Increase ${label}`}
        data-testid={testIds.inc}
        disabled={value >= max}
        onClick={() => commit(clamp(value + 1, min, max))}
      >
        <Plus aria-hidden />
      </Button>
    </div>
  );
}
