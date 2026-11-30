import type { Problem, ProblemSeverity } from "@netstack/format";
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  Info,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  editorStore,
  groupProblems,
  type ProblemStatus,
  ruleFor,
  summarizeProblems,
  useEditorStore,
} from "@/store";

const SEVERITY_STYLE: Record<
  ProblemSeverity,
  { icon: typeof Info; className: string; label: string }
> = {
  error: { icon: AlertCircle, className: "text-red-400", label: "Errors" },
  warning: { icon: AlertTriangle, className: "text-amber-400", label: "Warnings" },
  info: { icon: Info, className: "text-sky-400", label: "Info" },
};

/** Rendering thousands of rows would stall the editor; the rest is summarized. */
const MAX_ROWS = 200;

function ProblemRow({ problem }: { problem: Problem }) {
  const { icon: Icon, className } = SEVERITY_STYLE[problem.severity];
  const rule = ruleFor(problem.code);
  return (
    <li>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            data-testid="problem-item"
            data-code={problem.code}
            data-severity={problem.severity}
            className="flex w-full items-start gap-2 rounded px-2 py-1 text-left text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => editorStore.getState().selectProblem(problem)}
          >
            <Icon className={cn("mt-0.5 size-3.5 shrink-0", className)} aria-hidden />
            <span className="shrink-0 font-mono text-muted-foreground">{problem.code}</span>
            <span className="min-w-0 flex-1">{problem.message}</span>
          </button>
        </TooltipTrigger>
        {rule && (
          <TooltipContent side="top" className="max-w-sm">
            <div className="font-medium">
              {rule.code} · {rule.title}
            </div>
            <div className="opacity-80">{rule.description}</div>
          </TooltipContent>
        )}
      </Tooltip>
    </li>
  );
}

export function ProblemsPanel() {
  const problems = useEditorStore((s) => s.ui.problems);
  const open = useEditorStore((s) => s.ui.panels.problems);
  const summary = summarizeProblems(problems);
  const groups = groupProblems(problems);
  let budget = MAX_ROWS;

  return (
    <section
      aria-label="Problems"
      data-testid="problems-panel"
      data-open={open}
      className={cn("flex shrink-0 flex-col border-t", open ? "h-44" : "h-9")}
    >
      <header className="flex h-9 shrink-0 items-center gap-2 px-3">
        <button
          type="button"
          data-testid="problems-toggle"
          aria-expanded={open}
          className="flex items-center gap-1.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => editorStore.getState().setPanel("problems", !open)}
        >
          {open ? (
            <ChevronDown className="size-4" aria-hidden />
          ) : (
            <ChevronUp className="size-4" aria-hidden />
          )}
          Problems
        </button>
        <Badge
          variant="destructive"
          data-testid="count-error"
          className={cn(summary.errors === 0 && "opacity-40")}
        >
          {summary.errors} {summary.errors === 1 ? "error" : "errors"}
        </Badge>
        <Badge
          variant="outline"
          data-testid="count-warning"
          className={cn(
            "border-amber-500/50 text-amber-400",
            summary.warnings === 0 && "opacity-40",
          )}
        >
          {summary.warnings} {summary.warnings === 1 ? "warning" : "warnings"}
        </Badge>
        <Badge
          variant="outline"
          data-testid="count-info"
          className={cn("border-sky-500/50 text-sky-400", summary.infos === 0 && "opacity-40")}
        >
          {summary.infos} info
        </Badge>
      </header>
      {open && (
        <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-2" data-testid="problems-list">
          {problems.length === 0 && (
            <p className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
              <CircleCheck className="size-4 text-emerald-400" aria-hidden /> No problems found.
            </p>
          )}
          {groups.map((g) => {
            const shown = g.problems.slice(0, Math.max(0, budget));
            budget -= shown.length;
            return (
              <div key={g.severity} data-testid={`problems-group-${g.severity}`}>
                <h3 className="px-2 pt-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {SEVERITY_STYLE[g.severity].label} ({g.problems.length})
                </h3>
                <ul>
                  {shown.map((p) => (
                    <ProblemRow key={`${p.code}|${p.path ?? ""}|${p.message}`} problem={p} />
                  ))}
                </ul>
                {shown.length < g.problems.length && (
                  <p className="px-2 py-1 text-xs text-muted-foreground">
                    … and {g.problems.length - shown.length} more
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

const STATUS_LABEL: Record<ProblemStatus, (n: { errors: number; warnings: number }) => string> = {
  valid: () => "✔ valid",
  warning: ({ warnings }) => `⚠ ${warnings} ${warnings === 1 ? "warning" : "warnings"}`,
  error: ({ errors }) => `✖ ${errors} ${errors === 1 ? "error" : "errors"}`,
};

/** Toolbar indicator; click opens the problems panel. */
export function ProblemStatusButton() {
  const problems = useEditorStore((s) => s.ui.problems);
  const summary = summarizeProblems(problems);
  return (
    <Button
      variant="ghost"
      size="sm"
      data-testid="problem-status"
      data-status={summary.status}
      title="Show problems"
      className={cn(
        summary.status === "valid" && "text-emerald-400",
        summary.status === "warning" && "text-amber-400",
        summary.status === "error" && "text-red-400",
      )}
      onClick={() => editorStore.getState().setPanel("problems", true)}
    >
      {STATUS_LABEL[summary.status](summary)}
    </Button>
  );
}
