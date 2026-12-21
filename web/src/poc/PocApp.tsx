// POC, frontend only: guided 3-segment capture, simulated result, 3D acne face.
// Screens live in the URL hash so that the phone's back button works.

import { lazy, Suspense, useEffect, useState } from "react";

import Capture from "./Capture";
import { SEGMENTS, type Segment, type Shot } from "./regions";
import Results from "./Results";
import "./poc.css";

const Face3D = lazy(() => import("./Face3D"));

type Screen = "intro" | "capture" | "results" | "face" | "myface";

function readScreen(): Screen {
  const h = location.hash.slice(1);
  return h === "capture" || h === "results" || h === "face" || h === "myface" ? h : "intro";
}

function go(to: Screen) {
  location.hash = to;
  scrollTo(0, 0);
}

export default function PocApp() {
  const [screen, setScreen] = useState<Screen>(readScreen);
  const [shots, setShots] = useState<Shot[]>([]);
  const [steps, setSteps] = useState<Segment[]>(SEGMENTS);

  useEffect(() => {
    const sync = () => setScreen(readScreen());
    addEventListener("hashchange", sync);
    return () => removeEventListener("hashchange", sync);
  }, []);

  const capture = (which: Segment[]) => {
    setSteps(which);
    go("capture");
  };
  const complete = SEGMENTS.every((s) => shots.some((x) => x.segment === s));
  const leave = () => go(complete ? "results" : "intro");

  if (screen === "capture")
    return (
      <Capture
        steps={steps}
        onCancel={leave}
        onDone={(fresh) => {
          setShots((old) => [...old.filter((o) => !fresh.some((f) => f.segment === o.segment)), ...fresh]);
          // replace, so that "back" from the results doesn't reopen the camera
          location.replace("#results");
        }}
      />
    );
  if (screen === "face" || (screen === "myface" && complete))
    return (
      <Suspense>
        <Face3D key={screen} shots={screen === "myface" ? shots : null} onBack={leave} />
      </Suspense>
    );
  if (screen === "results" && complete)
    return (
      <Results
        shots={shots}
        onRetake={(s) => capture([s])}
        onRestart={() => capture(SEGMENTS)}
        onOpenMyFace={() => go("myface")}
        onOpenExample={() => go("face")}
      />
    );
  return <Intro onStart={() => capture(SEGMENTS)} onOpenFace={() => go("face")} />;
}

function Intro({ onStart, onOpenFace }: { onStart: () => void; onOpenFace: () => void }) {
  return (
    <main className="poc-page">
      <header>
        <p className="demo-tag">AcneDetNet demo</p>
        <h1>Scan your face in 3 photos</h1>
        <p className="muted">Follow the guide on screen. Each photo is taken for you when you hold still.</p>
      </header>

      <ol className="poses">
        <li>
          <FaceIcon turn={0} />
          <b>Front</b>
          <span>Look straight</span>
        </li>
        <li>
          <FaceIcon turn={1} />
          <b>Left cheek</b>
          <span>Turn right</span>
        </li>
        <li>
          <FaceIcon turn={-1} />
          <b>Right cheek</b>
          <span>Turn left</span>
        </li>
      </ol>

      <ul className="tips">
        <li>Find even light, facing a window if you can</li>
        <li>Take off glasses and move hair off your face</li>
        <li>Hold the phone at eye level</li>
      </ul>

      <div className="actions">
        <button type="button" onClick={onStart}>
          Start scan
        </button>
        <button type="button" className="link" onClick={onOpenFace}>
          Skip to the 3D face
        </button>
      </div>
      <p className="fine">
        Your photos stay on this device. The face guide (Google MediaPipe) sends usage statistics to Google, never
        images. This demo isn't medical advice.
      </p>
    </main>
  );
}

/** Face as seen in the mirrored camera view, with the captured segment filled. */
function FaceIcon({ turn }: { turn: -1 | 0 | 1 }) {
  const cheek = "M11 38 L38 38 L42 60 L36 70 L38 87 Q14 80 10 50Z";
  const front = "M16 24 Q40 -6 64 24 L64 34 L50 36 L48 60 L54 72 Q40 96 26 72 L32 60 L30 36 L16 34Z";
  const flip = turn < 0 ? "translate(80 0) scale(-1 1)" : undefined;
  const s = turn === 0 ? 0 : 9; // drawn turned to the right, flipped for the other side
  return (
    <svg viewBox="0 0 80 96" aria-hidden="true">
      <g transform={flip}>
        <ellipse cx="40" cy="48" rx="30" ry="40" className="skin" />
        <path className="zone" d={turn === 0 ? front : cheek} />
        <circle cx={28 + s} cy="42" r="2.6" className="ink" />
        <circle cx={52 + s} cy="42" r="2.6" className="ink" />
        <path d={`M${40 + s * 1.4} 44 l4 13 h-6`} className="line" />
        <path d={`M${31 + s} 70 q9 5 18 0`} className="line" />
      </g>
    </svg>
  );
}
