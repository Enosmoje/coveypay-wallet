"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Lock, Mail, MailCheck, UserRound } from "lucide-react";
import { Button, Input, Label, Segmented } from "@/components/ui";
import { Disclaimer, Logo } from "@/components/Logo";
import { browserClient } from "@/lib/supabase/browser";

export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}

function Login() {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<"signin" | "signup">(params.get("mode") === "signup" ? "signup" : "signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(params.get("error") === "link" ? "That link has expired or was already used. Sign in instead." : null);
  const [checkEmail, setCheckEmail] = useState(false);
  const sb = browserClient();
  // Only same-site paths, so a link can't send people elsewhere after login.
  const nextRaw = params.get("next");
  const next = nextRaw && nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "/dashboard";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!sb) return;
    setBusy(true);
    setErr(null);
    try {
      if (mode === "signup") {
        if (password.length < 8) throw new Error("Use at least 8 characters for your password.");
        const { data, error } = await sb.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: name.trim() },
            emailRedirectTo: `${window.location.origin}/auth/callback${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`,
          },
        });
        if (error) throw error;
        if (!data.session) {
          setCheckEmail(true);
          return;
        }
      } else {
        const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      }
      router.replace(next);
      router.refresh();
    } catch (e) {
      const m = (e as Error).message || "Something went wrong.";
      setErr(
        /invalid login credentials/i.test(m)
          ? "Wrong email or password."
          : /email not confirmed/i.test(m)
            ? "Please confirm your email first. Check your inbox for the link."
            : /rate limit/i.test(m)
              ? "Too many attempts. Wait a few minutes and try again."
              : m,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-mist">
      <header className="weave relative bg-gradient-to-r from-navy-900 via-navy-800 to-navy-700 shadow-sm">
        <div className="mx-auto flex h-14 max-w-5xl items-center px-4">
          <Logo dark />
        </div>
      </header>

      <main className="flex flex-1 items-start justify-center px-4 py-10">
        <div className="w-full max-w-sm space-y-5 rounded-3xl border border-mist-deep bg-white p-6 shadow-sm">
          {!sb ? (
            <>
              <h1 className="text-xl font-semibold">Sign in</h1>
              <p className="text-sm text-slate-600">Accounts aren&apos;t switched on for this site yet. You can still use the demo wallet.</p>
            </>
          ) : checkEmail ? (
            <div className="space-y-3 py-4 text-center">
              <MailCheck className="mx-auto h-12 w-12 text-lagoon-600" />
              <h1 className="text-xl font-semibold">Check your email</h1>
              <p className="text-sm text-slate-600">
                We sent a confirmation link to <strong>{email}</strong>. Tap it to open your wallet.
              </p>
            </div>
          ) : (
            <>
              <div>
                <h1 className="text-2xl font-semibold">{mode === "signin" ? "Welcome back" : "Create your account"}</h1>
                <p className="text-sm text-slate-500">
                  {mode === "signin" ? "Sign in to your CoveyPay wallet." : "Your wallet, cards and history, saved across all your devices."}
                </p>
              </div>
              <Segmented value={mode} onChange={setMode} options={[{ value: "signin", label: "Sign in" }, { value: "signup", label: "Create account" }]} />
              <form className="space-y-4" onSubmit={submit}>
                {mode === "signup" && (
                  <div>
                    <Label htmlFor="name">Full name</Label>
                    <div className="relative">
                      <UserRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input id="name" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className="pl-9" />
                    </div>
                  </div>
                )}
                <div>
                  <Label htmlFor="email">Email</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className="pl-9" />
                  </div>
                </div>
                <div>
                  <Label htmlFor="password">Password</Label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      id="password"
                      type="password"
                      required
                      minLength={mode === "signup" ? 8 : undefined}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete={mode === "signup" ? "new-password" : "current-password"}
                      className="pl-9"
                    />
                  </div>
                  {mode === "signup" && <p className="mt-1 text-xs text-slate-400">At least 8 characters</p>}
                </div>
                {err && <p className="text-sm text-rose-600">{err}</p>}
                <Button type="submit" variant="teal" size="lg" className="w-full" loading={busy}>
                  {mode === "signin" ? "Sign in" : "Create account"} <ArrowRight className="h-4 w-4" />
                </Button>
              </form>
            </>
          )}
          <p className="text-center text-sm text-slate-500">
            Just looking?{" "}
            <Link href="/dashboard" className="font-medium text-lagoon-700 underline">
              Try the demo wallet
            </Link>
          </p>
        </div>
      </main>
      <footer className="px-4 pb-5">
        <Disclaimer />
      </footer>
    </div>
  );
}
