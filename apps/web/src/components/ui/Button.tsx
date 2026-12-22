import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "subtle";

const VARIANT_CLASSES: Record<Variant, string> = {
  primary:
    "bg-[#B7F34A] text-[#07111F] hover:bg-[#c8f76c] active:scale-[0.99] focus-visible:ring-[#B7F34A]",
  secondary:
    "border border-[#22344D] bg-[#17263A] text-slate-100 hover:border-slate-500/70 hover:bg-[#1e314b] focus-visible:ring-[#B7F34A]",
  subtle:
    "border border-slate-700/60 bg-[#101D2D] text-slate-200 hover:border-[#B7F34A]/50 hover:text-white focus-visible:ring-[#B7F34A]",
  ghost:
    "text-slate-300 hover:bg-[#17263A] hover:text-white focus-visible:ring-slate-400",
  danger:
    "border border-[#F05252]/40 bg-[#F05252]/15 text-red-200 hover:bg-[#F05252]/25 focus-visible:ring-[#F05252]",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
}

export function Button({
  variant = "primary",
  className = "",
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-[38px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold tracking-tight transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#07111F] disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${className}`}
      {...props}
    />
  );
}
