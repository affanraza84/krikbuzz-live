import type { HTMLAttributes } from "react";

type BadgeVariant = "neutral" | "live" | "success" | "lime" | "warning" | "danger";

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  neutral: "border-slate-700/80 bg-[#17263A] text-slate-300",
  live: "border-[#F05252]/45 bg-[#F05252]/15 text-red-300",
  success: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  lime: "border-[#B7F34A]/45 bg-[#B7F34A]/12 text-[#B7F34A]",
  warning: "border-amber-500/40 bg-amber-500/15 text-amber-200",
  danger: "border-[#F05252]/55 bg-[#F05252]/20 text-red-200",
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
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] ${BADGE_CLASSES[variant]} ${className}`}
      {...props}
    />
  );
}
