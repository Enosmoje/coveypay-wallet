"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Camera, CheckCircle2, Eye, Loader2, RotateCcw, ScanFace, XCircle } from "lucide-react";
import { useFaceTracking } from "@/lib/vision/useFaceTracking";
import { framingIssue, StepTracker, type FaceSignals } from "@/lib/vision/signals";
import {
  STEP_COPY,
  type LivenessChallenge,
  type LivenessEvent,
  type LivenessKind,
  type LivenessStep,
} from "@/lib/security/liveness";
import { ScanViewfinder, coverTransform } from "./ScanViewfinder";
import { cn } from "@/lib/cn";
import { buzz, getPref, setPref, speak } from "@/lib/a11y";
import { Volume2, VolumeX } from "lucide-react";

type Phase = "intro" | "starting" | "calibrating" | "challenge" | "submitting" | "passed" | "failed";

const STEP_TIMEOUT_MS = 12_000;

export function LivenessScanner({
  kind,
  onPassed,
}: {
  kind: LivenessKind;
  onPassed?: (ctx: { video: HTMLVideoElement | null; lastSignals: FaceSignals | null }) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const trackerRef = useRef(new StepTracker());
  const challengeRef = useRef<LivenessChallenge | null>(null);
  const eventsRef = useRef<LivenessEvent[]>([]);
  const stepIdxRef = useRef(0);
  const startRef = useRef(0);
  const stepStartRef = useRef(0);
  const framesRef = useRef({ face: 0, total: 0 });
  const phaseRef = useRef<Phase>("intro");
  const lastSignalsRef = useRef<FaceSignals | null>(null);

  const [phase, setPhaseState] = useState<Phase>("intro");
  const [stepIdx, setStepIdx] = useState(0);
  const [hint, setHint] = useState<string | null>(null);
  const [reasons, setReasons] = useState<string[]>([]);
  const [readout, setReadout] = useState<{ yaw: number; gaze: number; blink: number; mouth: number } | null>(null);
  const [showReadout, setShowReadout] = useState(false);
  const [voice, setVoice] = useState(false);
  useEffect(() => setVoice(getPref("voice")), []);

  const onFrameRef = useRef<(s: FaceSignals, v: HTMLVideoElement) => void>(() => {});
  const tracking = useFaceTracking(useCallback((s: FaceSignals, v: HTMLVideoElement) => onFrameRef.current(s, v), []));
  const showReadoutRef = useRef(false);
  showReadoutRef.current = showReadout;

  const setPhase = (p: Phase) => {
    phaseRef.current = p;
    setPhaseState(p);
  };

  const submit = useCallback(async () => {
    setPhase("submitting");
    tracking.stop();
    const ch = challengeRef.current!;
    try {
      const res = await fetch("/api/auth/liveness", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "verify",
          result: {
            token: ch.token,
            events: eventsRef.current,
            faceFrames: framesRef.current.face,
            totalFrames: framesRef.current.total,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.passed) {
        setPhase("passed");
        onPassed?.({ video: tracking.videoRef.current, lastSignals: lastSignalsRef.current });
      } else {
        setReasons(data.reasons ?? ["Verification failed."]);
        setPhase("failed");
      }
    } catch {
      setReasons(["Network error while verifying. Try again."]);
      setPhase("failed");
    }
  }, [onPassed, tracking]);

  const fail = useCallback((why: string) => {
    tracking.stop();
    setReasons([why]);
    setPhase("failed");
  }, [tracking]);

  const onFrame = useCallback(
    (s: FaceSignals, video: HTMLVideoElement) => {
      lastSignalsRef.current = s;
      draw(canvasRef.current, video, s, kind);
      const p = phaseRef.current;
      if (p !== "calibrating" && p !== "challenge") return;

      const issue = framingIssue(s);
      framesRef.current.total++;
      if (!issue) framesRef.current.face++;

      const tracker = trackerRef.current;
      // Most people turn their head at first; coach them straight away.
      const curStep = challengeRef.current?.steps[stepIdxRef.current];
      const headMoved =
        p === "challenge" && kind === "eye" && curStep?.startsWith("LOOK_") && Math.abs(tracker.rel(s).yaw) > 0.2;
      const shown = issue ?? (headMoved ? "Keep your head still and move only your eyes" : null);
      setHint((h) => (h === shown ? h : shown));

      if (showReadoutRef.current) {
        const r = tracker.rel(s);
        setReadout({ yaw: r.yaw, gaze: r.gaze, blink: s.blink, mouth: Math.max(s.jawOpen, s.mouthGap) });
      }
      if (issue) return;

      if (p === "calibrating") {
        tracker.calibrate(s);
        if (tracker.calibrated) {
          startRef.current = performance.now();
          stepStartRef.current = startRef.current;
          tracker.reset();
          setPhase("challenge");
        }
        return;
      }

      const steps = challengeRef.current!.steps;
      const i = stepIdxRef.current;
      if (performance.now() - stepStartRef.current > STEP_TIMEOUT_MS) {
        fail(`Timed out on "${STEP_COPY[steps[i]].title}". Make sure your face is well lit and try again.`);
        return;
      }
      if (tracker.update(steps[i], s)) {
        eventsRef.current.push({ step: steps[i], at: Math.round(performance.now() - startRef.current) });
        tracker.reset();
        stepStartRef.current = performance.now();
        if (i + 1 >= steps.length) {
          void submit();
        } else {
          stepIdxRef.current = i + 1;
          setStepIdx(i + 1);
        }
      }
    },
    [kind, submit, fail],
  );

  onFrameRef.current = onFrame;

  const begin = async () => {
    setReasons([]);
    setHint(null);
    eventsRef.current = [];
    stepIdxRef.current = 0;
    setStepIdx(0);
    framesRef.current = { face: 0, total: 0 };
    trackerRef.current = new StepTracker();
    setPhase("starting");
    try {
      const res = await fetch("/api/auth/liveness", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "challenge", kind }),
      });
      challengeRef.current = await res.json();
    } catch {
      fail("Could not reach the server.");
      return;
    }
    const err = await tracking.start();
    if (err) {
      setReasons([err]);
      setPhase("failed");
      return;
    }
    setPhase("calibrating");
  };

  const steps = challengeRef.current?.steps ?? [];
  const current: LivenessStep | undefined = steps[stepIdx];

  // Spoken guidance (for blind / low-vision users; screen readers also read the live region below).
  useEffect(() => {
    if (phase === "calibrating") speak("Hold your phone at arm's length and look straight at the camera.");
    if (phase === "passed") speak(kind === "face" ? "Face verified." : "Eyes verified.");
    if (phase === "failed") speak(`Check failed. ${reasons[0] ?? ""}`);
  }, [phase, kind, reasons]);
  useEffect(() => {
    if (phase === "challenge" && current) {
      if (stepIdx > 0) buzz(40);
      speak(`Step ${stepIdx + 1} of ${steps.length}. ${STEP_COPY[current].title}. ${STEP_COPY[current].hint}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, stepIdx]);
  useEffect(() => {
    if (hint && (phase === "challenge" || phase === "calibrating")) speak(hint);
  }, [hint, phase]);
  const progress =
    phase === "passed" ? 1 : phase === "challenge" || phase === "submitting" ? (stepIdx + (phase === "submitting" ? 1 : 0)) / Math.max(1, steps.length) : 0;
  const tone =
    phase === "passed" ? "success" : phase === "failed" ? "fail" : hint ? "warn" : phase === "intro" ? "idle" : "active";

  const Icon = kind === "face" ? ScanFace : Eye;
  const cameraProblem = tracking.state === "denied" || tracking.state === "error";

  return (
    <div className="space-y-4">
      {kind === "eye" && phase === "challenge" && current && <GazeTrack step={current} />}

      <ScanViewfinder videoRef={tracking.videoRef} canvasRef={canvasRef} progress={progress} tone={tone}>
        {(phase === "intro" || cameraProblem) && (
          <div className="absolute inset-0 grid place-items-center bg-slate-900 text-slate-400">
            <Icon className="h-16 w-16" strokeWidth={1.25} />
          </div>
        )}
        {(phase === "starting" || tracking.state === "loading") && (
          <div className="absolute inset-0 grid place-items-center bg-slate-900/80 text-white">
            <div className="flex flex-col items-center gap-2 text-sm">
              <Loader2 className="h-6 w-6 animate-spin" />
              Loading scanner…
            </div>
          </div>
        )}
        {phase === "passed" && (
          <div className="absolute inset-0 grid place-items-center bg-emerald-600/70 text-white">
            <CheckCircle2 className="h-20 w-20" />
          </div>
        )}
      </ScanViewfinder>

      <div className="min-h-[72px] text-center" aria-live="polite">
        {phase === "intro" && (
          <p className="text-sm text-slate-600">
            {kind === "face"
              ? "We'll ask you to do 3 random moves to prove you're a real person, not a photo or video."
              : "Blink twice, then follow a dot using only your eyes. Keep your head still, like reading a line of text."}
          </p>
        )}
        {phase === "calibrating" && (
          <p className="font-medium text-slate-800">{hint ?? "Hold still and look straight at the camera…"}</p>
        )}
        {phase === "challenge" && current && (
          <>
            <p className="text-lg font-semibold text-slate-900">
              {hint ? <span className="text-amber-600">{hint}</span> : STEP_COPY[current].title}
            </p>
            <p className="text-sm text-slate-500">
              Step {stepIdx + 1} of {steps.length} · {STEP_COPY[current].hint}
            </p>
          </>
        )}
        {phase === "submitting" && (
          <p className="flex items-center justify-center gap-2 text-slate-600">
            <Loader2 className="h-4 w-4 animate-spin" /> Verifying…
          </p>
        )}
        {phase === "passed" && (
          <p className="font-semibold text-emerald-700">
            {kind === "face" ? "Face liveness confirmed." : "Eye liveness confirmed."}
          </p>
        )}
        {phase === "failed" && (
          <div className="space-y-1">
            <p className="flex items-center justify-center gap-1 font-semibold text-rose-600">
              <XCircle className="h-4 w-4" /> Check failed
            </p>
            {reasons.map((r) => (
              <p key={r} className="text-sm text-slate-600">
                {r}
              </p>
            ))}
          </div>
        )}
      </div>

      {(phase === "intro" || phase === "failed" || phase === "passed" || cameraProblem) && (
        <button
          onClick={begin}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 font-medium text-white hover:bg-slate-800"
        >
          {phase === "intro" ? <Camera className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}
          {phase === "intro" ? `Start ${kind} scan` : "Scan again"}
        </button>
      )}

      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center">
        <button
          onClick={() => {
            const on = !voice;
            setVoice(on);
            setPref("voice", on);
            speak(on ? "Spoken guidance on." : "Spoken guidance off.", { force: true });
          }}
          aria-pressed={voice}
          className="flex items-center gap-1 text-xs font-medium text-lagoon-700 underline"
        >
          {voice ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />} Spoken guidance {voice ? "on" : "off"}
        </button>
        <button onClick={() => setShowReadout((v) => !v)} className="text-xs text-slate-500 underline">
          {showReadout ? "Hide" : "Show"} sensor readout
        </button>
        {showReadout && readout && (
          <p className="mt-1 font-mono text-xs text-slate-500">
            yaw {readout.yaw.toFixed(2)} · gaze {readout.gaze.toFixed(2)} · blink {readout.blink.toFixed(2)} · mouth {readout.mouth.toFixed(2)}
          </p>
        )}
      </div>
    </div>
  );
}

/** Wide track with a dot the user follows with their eyes. */
function GazeTrack({ step }: { step: LivenessStep }) {
  const pos = step === "LOOK_LEFT" ? "left-0" : step === "LOOK_RIGHT" ? "right-0" : "left-1/2 -translate-x-1/2";
  return (
    <div className="relative h-10 w-full rounded-full bg-slate-100">
      <div className="absolute inset-y-0 left-3 flex items-center text-slate-300">
        <ArrowLeft className="h-4 w-4" />
      </div>
      <div className="absolute inset-y-0 right-3 flex items-center text-slate-300">
        <ArrowRight className="h-4 w-4" />
      </div>
      <div className={cn("absolute top-1/2 -translate-y-1/2 transition-all duration-500", pos)}>
        <span className="relative flex h-10 w-10">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
          <span className="relative inline-flex h-10 w-10 rounded-full border-4 border-white bg-emerald-500 shadow" />
        </span>
      </div>
    </div>
  );
}

function draw(canvas: HTMLCanvasElement | null, video: HTMLVideoElement, s: FaceSignals, kind: LivenessKind) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { map, scale, dpr, cw, ch } = coverTransform(video, canvas);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);
  if (!s.landmarks) return;

  if (kind === "face") {
    ctx.fillStyle = "rgba(52, 211, 153, 0.75)";
    for (let i = 0; i < s.landmarks.length; i += 5) {
      const p = map(s.landmarks[i].x, s.landmarks[i].y);
      ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
    }
  } else {
    ctx.strokeStyle = "rgba(52, 211, 153, 0.95)";
    ctx.lineWidth = 2;
    for (const iris of s.irises) {
      const c = map(iris.x, iris.y);
      ctx.beginPath();
      ctx.arc(c.x, c.y, Math.max(3, iris.r * scale), 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}
