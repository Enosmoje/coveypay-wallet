"use client";

/** Small accessibility helpers: user preferences + spoken guidance (free, built into browsers). */

type Pref = "voice" | "largeText";
const KEY: Record<Pref, string> = { voice: "cp_a11y_voice", largeText: "cp_large_text" };

export function getPref(p: Pref): boolean {
  try {
    return localStorage.getItem(KEY[p]) === "1";
  } catch {
    return false;
  }
}

export function setPref(p: Pref, on: boolean) {
  try {
    localStorage.setItem(KEY[p], on ? "1" : "0");
  } catch {}
  if (p === "largeText") document.documentElement.classList.toggle("cp-large-text", on);
}

let lastText = "";
let lastAt = 0;

/** Speaks a short instruction (South African English voice when the phone has one). */
export function speak(text: string, { force = false } = {}) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  if (!force && !getPref("voice")) return;
  const now = Date.now();
  if (text === lastText && now - lastAt < 4000) return; // don't repeat the same hint constantly
  lastText = text;
  lastAt = now;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voices = synth.getVoices();
  u.voice = voices.find((v) => v.lang === "en-ZA") ?? voices.find((v) => v.lang?.startsWith("en")) ?? null;
  u.rate = 1;
  synth.speak(u);
}

export function buzz(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {}
}
