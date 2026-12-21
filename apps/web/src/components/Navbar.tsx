"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useAuthStore } from "@/store/useAuthStore";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";

export function Navbar() {
  const user = useAuthStore((s) => s.user);
  const hydrated = useAuthStore((s) => s.hydrated);
  const hydrate = useAuthStore((s) => s.hydrate);
  const logout = useAuthStore((s) => s.logout);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#090d16]/90 backdrop-blur-md">
      <nav
        aria-label="Primary"
        className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8"
      >
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="flex items-center gap-2 text-lg font-extrabold tracking-tight text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.8)]" />
            <span>
              Krikbuzz <span className="text-emerald-400">Live</span>
            </span>
          </Link>

          <div className="hidden items-center gap-1 sm:flex">
            <Link
              href="/matches/demo"
              className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-300 transition hover:bg-slate-800/70 hover:text-white"
            >
              Live Centre
            </Link>
            {user?.role === "ADMIN" ? (
              <Link
                href="/admin"
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-amber-300 transition hover:bg-amber-500/10"
              >
                Admin
              </Link>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-3">
          {!hydrated ? (
            <div className="h-8 w-28 animate-pulse rounded-lg bg-slate-800" />
          ) : user ? (
            <>
              <div className="hidden items-center gap-2 sm:flex">
                <span className="text-sm font-medium text-slate-200">
                  {user.displayName}
                </span>
                <Badge variant={user.role === "ADMIN" ? "warning" : "success"}>
                  {user.role}
                </Badge>
              </div>
              <Button variant="secondary" onClick={logout} className="px-3 py-1.5 text-xs">
                Sign out
              </Button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-300 transition hover:text-white"
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className="inline-flex items-center rounded-lg bg-emerald-500 px-3.5 py-1.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
              >
                Sign up
              </Link>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}
