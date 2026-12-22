"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useAuthStore } from "@/store/useAuthStore";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";

function TeamLogoMark() {
  return (
    <span
      aria-hidden="true"
      className="relative flex h-8 w-8 items-center justify-center rounded-xl bg-[#B7F34A] text-sm font-black text-[#07111F] shadow-[0_0_18px_rgba(183,243,74,0.3)]"
    >
      K
      <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#07111F] bg-[#F05252]" />
    </span>
  );
}

export function Navbar() {
  const pathname = usePathname();
  const user = useAuthStore((s) => s.user);
  const hydrated = useAuthStore((s) => s.hydrated);
  const hydrate = useAuthStore((s) => s.hydrate);
  const logout = useAuthStore((s) => s.logout);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  const navItems = [
    { href: "/", label: "Home" },
    { href: "/matches/demo", label: "Matches" },
    { href: "/matches/demo?tab=predictions", label: "Predictions" },
    { href: "/matches/demo?tab=leaderboard", label: "Leaderboard" },
  ];

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    if (href.startsWith("/matches/demo") && !href.includes("?")) {
      return pathname.startsWith("/matches/");
    }
    return pathname === href;
  };

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-400/12 bg-[#07111F]/92 backdrop-blur-md">
        <nav
          aria-label="Primary navigation"
          className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8"
        >
          <div className="flex items-center gap-6">
            <Link
              href="/"
              className="flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B7F34A]"
            >
              <TeamLogoMark />
              <div className="flex flex-col leading-none">
                <span className="text-base font-extrabold tracking-tight text-white">
                  Krikbuzz <span className="text-[#B7F34A]">Live</span>
                </span>
                <span className="mt-0.5 text-[9px] font-bold uppercase tracking-[0.18em] text-slate-400">
                  Match Centre
                </span>
              </div>
            </Link>

            <div className="hidden items-center gap-1 md:flex">
              {navItems.map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B7F34A] ${
                    isActive(item.href)
                      ? "bg-[#17263A] text-[#B7F34A]"
                      : "text-slate-300 hover:bg-[#101D2D] hover:text-white"
                  }`}
                >
                  {item.label}
                </Link>
              ))}
              {user?.role === "ADMIN" ? (
                <Link
                  href="/admin"
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                    pathname === "/admin"
                      ? "bg-amber-500/20 text-amber-200"
                      : "text-amber-300 hover:bg-amber-500/10"
                  }`}
                >
                  Admin
                </Link>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {!hydrated ? (
              <div className="h-9 w-24 animate-pulse rounded-xl bg-[#101D2D]" />
            ) : user ? (
              <>
                <div className="hidden items-center gap-2 rounded-full border border-slate-400/15 bg-[#101D2D] px-3 py-1 sm:flex">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#17263A] text-[11px] font-bold text-[#B7F34A]">
                    {user.displayName.charAt(0).toUpperCase()}
                  </span>
                  <span className="max-w-[120px] truncate text-xs font-semibold text-slate-200">
                    {user.displayName}
                  </span>
                  <Badge variant={user.role === "ADMIN" ? "warning" : "lime"}>
                    {user.role}
                  </Badge>
                </div>
                <Button
                  variant="subtle"
                  onClick={logout}
                  className="px-3 py-1.5 text-xs"
                >
                  Sign out
                </Button>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-300 transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B7F34A]"
                >
                  Log in
                </Link>
                <Link
                  href="/signup"
                  className="inline-flex min-h-[36px] items-center rounded-xl bg-[#B7F34A] px-3.5 py-1.5 text-sm font-bold text-[#07111F] transition hover:bg-[#c8f76c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B7F34A]"
                >
                  Sign up
                </Link>
              </>
            )}
          </div>
        </nav>
      </header>

      {/* Mobile bottom navigation bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-400/15 bg-[#07111F]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      >
        <div className="grid h-14 grid-cols-4 items-center px-2">
          <Link
            href="/"
            className={`flex flex-col items-center justify-center rounded-lg py-1 text-[11px] font-semibold ${
              pathname === "/" ? "text-[#B7F34A]" : "text-slate-400"
            }`}
          >
            Home
          </Link>
          <Link
            href="/matches/demo"
            className={`flex flex-col items-center justify-center rounded-lg py-1 text-[11px] font-semibold ${
              pathname.startsWith("/matches/") ? "text-[#B7F34A]" : "text-slate-400"
            }`}
          >
            Live
          </Link>
          <Link
            href="/matches/demo?tab=predictions"
            className="flex flex-col items-center justify-center rounded-lg py-1 text-[11px] font-semibold text-slate-400 hover:text-white"
          >
            Predict
          </Link>
          <Link
            href={user?.role === "ADMIN" ? "/admin" : user ? "/matches/demo?tab=leaderboard" : "/login"}
            className={`flex flex-col items-center justify-center rounded-lg py-1 text-[11px] font-semibold ${
              pathname === "/admin" || pathname === "/login"
                ? "text-[#B7F34A]"
                : "text-slate-400"
            }`}
          >
            {user?.role === "ADMIN" ? "Admin" : user ? "Ranks" : "Log in"}
          </Link>
        </div>
      </nav>
    </>
  );
}
