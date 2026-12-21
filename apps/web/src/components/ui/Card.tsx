import type { HTMLAttributes } from "react";

export function Card({
  className = "",
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`rounded-2xl border border-slate-800/90 bg-slate-900/70 shadow-lg shadow-black/20 backdrop-blur ${className}`}
      {...props}
    />
  );
}
