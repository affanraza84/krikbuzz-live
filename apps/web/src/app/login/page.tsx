"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/useAuthStore";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";

export default function LoginPage() {
  const router = useRouter();
  const setSession = useAuthStore((s) => s.setSession);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError("Please enter your email and password.");
      return;
    }

    setLoading(true);
    try {
      const auth = await api.login({ email: email.trim(), password });
      setSession(auth);
      router.push(auth.user.role === "ADMIN" ? "/admin" : "/matches/demo");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-md items-center px-4 py-12">
      <Card className="broadcast-surface w-full p-7 sm:p-9">
        <Badge variant="lime">Krikbuzz Live</Badge>
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-white">
          Welcome back
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Sign in to stream live deliveries, predict overs, and join stadium chat.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <label className="block text-xs font-semibold text-slate-300">
            Email address
            <Input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@example.com"
              className="mt-1.5"
            />
          </label>

          <label className="block text-xs font-semibold text-slate-300">
            Password
            <div className="relative mt-1.5">
              <Input
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="pr-16"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-[11px] font-bold text-slate-400 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B7F34A]"
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </label>

          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-[#F05252]/35 bg-[#F05252]/10 px-3 py-2 text-xs font-medium text-red-300"
            >
              {error}
            </p>
          ) : null}

          <Button type="submit" disabled={loading} className="w-full py-2.5">
            {loading ? "Signing in…" : "Log in"}
          </Button>
        </form>

        <p className="mt-6 text-center text-xs text-slate-400">
          New to Krikbuzz Live?{" "}
          <Link
            href="/signup"
            className="font-bold text-[#B7F34A] hover:underline"
          >
            Create a fan account
          </Link>
        </p>
      </Card>
    </main>
  );
}
