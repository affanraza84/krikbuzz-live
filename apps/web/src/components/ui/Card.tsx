import type { HTMLAttributes } from "react";

export function Card({
  className = "",
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`rounded-2xl border border-slate-400/15 bg-[#101D2D] shadow-xl shadow-black/25 ${className}`}
      {...props}
    />
  );
}
