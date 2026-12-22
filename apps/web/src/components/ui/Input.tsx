import type { InputHTMLAttributes } from "react";

export function Input({
  className = "",
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`min-h-[42px] w-full rounded-xl border border-[#22344D] bg-[#07111F] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 transition focus:border-[#B7F34A] focus:outline-none focus:ring-2 focus:ring-[#B7F34A]/25 disabled:opacity-60 ${className}`}
      {...props}
    />
  );
}
