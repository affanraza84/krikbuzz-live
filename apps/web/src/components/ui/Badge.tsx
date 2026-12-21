import type { HTMLAttributes } from "react";

type BadgeVariant = "neutral" | "live" | "success" | "warning" | "danger";

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  neutral: "border-slate-700 bg-slate-800/80 text-slate-300",
  live: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  success: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  warning: "border-amber-500/40 bg-amber-500/15 text-amber-200",
  danger: "border-rose-500/50 bg-rose-500/20 text-rose-200",
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

export function Badge({
  variant = "neutral",
  className = "",
  ...props
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${BADGE_CLASSES[variant]} ${className}`}
      {...props}
    />
  );
}
