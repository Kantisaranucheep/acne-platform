import { useEffect, useRef, useState } from "react";

import {
  checkLight,
  checkPlacement,
  checkPose,
  checkTilt,
  headPose,
  makeCanvas,
  regionMask,
  SEGMENT_LABEL,
  tintedRegion,
  type Point,
  type Point3,
  type Segment,
  type Shot,
} from "./regions";
import { loadLandmarker, loadSegmenter, skinMask } from "./vision";

const HOLD_MS = 1000;
const BREAK_MS = 1600; // pause between two segments, time to read the next instruction
const STILL_LIMIT = 0.012; // nose movement per frame, as a fraction of the oval height
const SKIN_MODEL_WAIT_MS = 8000;

const NEXT_STEP: Record<Segment, string> = {
  front: "Look straight at the camera",
  left: "Now turn your head to the right",
  right: "Now turn your head to the left",
};

interface Hud {
  message: string;
  distance: boolean;
  light: boolean;
  pose: boolean;
}
const NO_FACE: Hud = { message: "Put your face in the oval", distance: false, light: false, pose: false };

interface Props {
  steps: Segment[];
  onDone: (shots: Shot[]) => void;
  onCancel: () => void;
}

export default function Capture({ steps, onDone, onCancel }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  const [status, setStatus] = useState<"loading" | "live" | "saving">("loading");
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [step, setStep] = useState(0);
  const [onBreak, setOnBreak] = useState(false);
  const [hud, setHud] = useState<Hud>(NO_FACE);
  const [debug] = useState(() => new URLSearchParams(location.search).has("debug"));
  const [ratioText, setRatioText] = useState("");

  useEffect(() => {
    const video = videoRef.current!;
    const overlay = overlayRef.current!;
    const ctx = overlay.getContext("2d")!;
    const probe = makeCanvas(48, 48);
    const probeCtx = probe.getContext("2d", { willReadFrequently: true })!;
    let stopped = false;
    let frame = 0;
    let stream: MediaStream | null = null;

    const taken: { segment: Segment; image: HTMLCanvasElement; landmarks: Point3[] }[] = [];
    let index = 0;
    let held = 0;
    let breakUntil = 0;
    let last = performance.now();
    let lastVideoTime = -1;
    let lastNose: Point | null = null;
    let shown = NO_FACE;

    const show = (next: Hud) => {
      if (next.message === shown.message && next.distance === shown.distance && next.light === shown.light && next.pose === shown.pose)
        return;
      shown = next;
      setHud(next);
    };

    async function start() {
      setError(null);
      setStatus("loading");
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("The browser blocks the camera on this address. Open the page over https:// or on localhost.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: "user", width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
      } catch (e) {
        const name = e instanceof DOMException ? e.name : "";
        if (!stopped)
          setError(
            name === "NotAllowedError"
              ? "Camera access is off. Allow the camera for this site in your browser settings, then try again."
              : name === "NotFoundError"
                ? "No camera was found on this device."
                : "The camera couldn't start. Close other apps that use it, then try again.",
          );
        return;
      }
      if (stopped) return stream.getTracks().forEach((t) => t.stop());
      video.srcObject = stream;
      try {
        const [model] = await Promise.all([loadLandmarker(), video.play()]);
        if (stopped) return;
        void loadSegmenter(); // in the background, needed only at the end
        setStatus("live");
        last = performance.now();
        const loop = () => {
          if (stopped) return;
          frame = requestAnimationFrame(loop);
          tick(model);
        };
        loop();
      } catch (e) {
        console.error(e);
        if (!stopped) setError("The face guide couldn't load. Check your connection, then try again.");
      }
    }

    function tick(model: Awaited<ReturnType<typeof loadLandmarker>>) {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || video.currentTime === lastVideoTime || index >= steps.length) return;
      lastVideoTime = video.currentTime;
      const now = performance.now();
      const dt = Math.min(now - last, 120);
      last = now;

      const W = overlay.clientWidth;
      const H = overlay.clientHeight;
      const dpr = Math.min(devicePixelRatio, 2);
      if (overlay.width !== Math.round(W * dpr) || overlay.height !== Math.round(H * dpr)) {
        overlay.width = Math.round(W * dpr);
        overlay.height = Math.round(H * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const ovalH = Math.min(H * 0.54, W * 1.08);
      const oval = { cx: W / 2, cy: H * 0.47, h: ovalH, w: ovalH * 0.76 };
      // the video is mirrored and covers the screen
      const scale = Math.max(W / vw, H / vh);
      const ox = (W - vw * scale) / 2;
      const oy = (H - vh * scale) / 2;
      const toScreen = (p: Point) => ({ x: W - (p.x * vw * scale + ox), y: p.y * vh * scale + oy });

      const segment = steps[index];
      const resting = now < breakUntil;
      const lm = model.detectForVideo(video, now).faceLandmarks[0] as Point3[] | undefined;
      let ready = false;

      if (lm && !resting) {
        const screen = lm.map(toScreen);
        const head = headPose(lm);
        const place = checkPlacement(screen, oval);
        const light = checkLight(brightness(lm, vw, vh));
        const pose = checkPose(segment, head);
        const tilt = checkTilt(screen);
        const nose = screen[1];
        // scaled to a 30 fps frame so that slow phones aren't judged more strictly
        const moved = lastNose ? (Math.hypot(nose.x - lastNose.x, nose.y - lastNose.y) / ovalH) * (33 / Math.max(dt, 16)) : 1;
        lastNose = nose;

        const problem = [place, light, pose, tilt].find((c) => !c.ok);
        ready = !problem;
        if (ready && moved < STILL_LIMIT) held += dt;
        else held = Math.max(0, held - dt * (ready ? 1 : 3));
        show({ message: problem?.message ?? "Hold still", distance: place.ok, light: light.ok, pose: pose.ok && tilt.ok });
        if (debug) setRatioText(`ratio ${head.ratio.toFixed(2)} · turn ${head.turn.toFixed(0)}° · move ${moved.toFixed(4)} · ${Math.round(dt)} ms`);
      } else {
        held = 0;
        lastNose = null;
        if (!resting) show(NO_FACE);
      }

      // --- overlay: dimmed surround, live segment, progress ring ---
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = "rgb(8 14 24 / 0.62)";
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.ellipse(oval.cx, oval.cy, oval.w / 2, oval.h / 2, 0, 0, Math.PI * 2);
      ctx.fill("evenodd");
      if (lm && !resting) {
        const mw = 360;
        const tint = tintedRegion(regionMask(lm, segment, mw, (mw * vh) / vw), ready ? "#3ddc84" : "#ffffff", 0.16, 1);
        ctx.save();
        ctx.translate(W, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(tint, ox, oy, vw * scale, vh * scale);
        ctx.restore();
      }
      const ring = (color: string, part: number) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.ellipse(oval.cx, oval.cy, oval.w / 2 + 7, oval.h / 2 + 7, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * part);
        ctx.stroke();
      };
      ring("rgb(255 255 255 / 0.35)", 1);
      if (held > 0) ring("#3ddc84", Math.min(1, held / HOLD_MS));

      if (lm && held >= HOLD_MS) {
        const image = makeCanvas(vw, vh);
        image.getContext("2d")!.drawImage(video, 0, 0);
        taken.push({ segment, image, landmarks: lm.map(({ x, y, z }) => ({ x, y, z })) });
        navigator.vibrate?.(60);
        held = 0;
        index += 1;
        if (index >= steps.length) return void finish();
        breakUntil = now + BREAK_MS;
        setStep(index);
        setOnBreak(true);
        setTimeout(() => !stopped && setOnBreak(false), BREAK_MS);
      }
    }

    /** Mean grey level inside the face box. */
    function brightness(lm: Point[], vw: number, vh: number): number {
      const xs = lm.map((p) => p.x);
      const ys = lm.map((p) => p.y);
      const x = Math.max(0, Math.min(...xs));
      const y = Math.max(0, Math.min(...ys));
      const w = Math.min(1, Math.max(...xs)) - x;
      const h = Math.min(1, Math.max(...ys)) - y;
      if (w <= 0 || h <= 0) return 0;
      probeCtx.drawImage(video, x * vw, y * vh, w * vw, h * vh, 0, 0, probe.width, probe.height);
      const d = probeCtx.getImageData(0, 0, probe.width, probe.height).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      return sum / (d.length / 4);
    }

    async function finish() {
      setStatus("saving");
      video.pause();
      stream?.getTracks().forEach((t) => t.stop());
      const shots: Shot[] = [];
      for (const t of taken) {
        const skin = t.segment === "front" ? await skinMask(t.image, SKIN_MODEL_WAIT_MS) : null;
        shots.push({ ...t, mask: regionMask(t.landmarks, t.segment, t.image.width, t.image.height, skin) });
      }
      if (!stopped) doneRef.current(shots);
    }

    void start();
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // `steps` is fixed while this screen is open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const segment = steps[Math.min(step, steps.length - 1)];
  const message = status === "saving" ? "All done" : onBreak ? NEXT_STEP[segment] : hud.message;

  return (
    <main className="cap">
      <video ref={videoRef} playsInline muted />
      <canvas ref={overlayRef} />

      <header className="cap-top">
        <button type="button" className="cap-close" onClick={onCancel} aria-label="Close camera">
          ✕
        </button>
        <ol className="cap-steps">
          {steps.map((s, i) => (
            <li key={s} className={i < step || status === "saving" ? "done" : i === step ? "now" : ""}>
              {SEGMENT_LABEL[s]}
            </li>
          ))}
        </ol>
      </header>

      {status !== "loading" && !error && (
        <>
          <div className="cap-say" role="status">
            {message}
          </div>
          {status === "live" && segment !== "front" && (onBreak || !hud.pose) && (
            <div className={`cap-arrow ${segment === "left" ? "to-right" : "to-left"}`} aria-hidden="true">
              {segment === "left" ? "→" : "←"}
            </div>
          )}
          <footer className="cap-checks">
            <span className={hud.distance ? "ok" : ""}>Distance</span>
            <span className={hud.light ? "ok" : ""}>Light</span>
            <span className={hud.pose ? "ok" : ""}>Pose</span>
          </footer>
          {onBreak && <div className="cap-flash" key={step} />}
        </>
      )}
      {debug && <pre className="cap-debug">{ratioText}</pre>}

      {(status !== "live" || error) && (
        <div className="cap-cover" role="status">
          {error ? (
            <>
              <p>{error}</p>
              <button type="button" onClick={() => setAttempt((n) => n + 1)}>
                Try again
              </button>
              <button type="button" className="cap-quiet" onClick={onCancel}>
                Go back
              </button>
            </>
          ) : (
            <>
              <div className="spin" />
              <p>{status === "saving" ? "Cutting out the 3 segments…" : "Starting the camera…"}</p>
            </>
          )}
        </div>
      )}
    </main>
  );
}
