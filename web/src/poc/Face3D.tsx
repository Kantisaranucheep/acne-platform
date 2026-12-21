import { useEffect, useRef, useState } from "react";

import { ACNE, type AcneClass } from "./acne";
import { EXAMPLE_SPOTS, loadExampleFace } from "./exampleFace";
import { createViewer, type FaceViewer } from "./faceViewer";
import type { Shot } from "./regions";
import TypeChips from "./TypeChips";
import { buildUserFace, userSpots } from "./userFace";

interface Props {
  /** The user's 3 photos, or null for the example face */
  shots: Shot[] | null;
  onBack: () => void;
}

export default function Face3D({ shots, onBack }: Props) {
  const [spots] = useState(() => (shots ? userSpots(shots) : EXAMPLE_SPOTS));
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<FaceViewer | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [selected, setSelected] = useState<number | null>(null);
  const [only, setOnly] = useState<AcneClass | null>(null);

  useEffect(() => {
    let closed = false;
    // the timeout lets the spinner show before the heavy work starts
    const model = shots
      ? new Promise((resolve) => setTimeout(resolve, 50)).then(() => buildUserFace(shots))
      : loadExampleFace();
    model
      .then((m) => {
        if (closed) return;
        sceneRef.current = createViewer(hostRef.current!, m, setSelected);
        setState("ready");
      })
      .catch((e) => {
        if (closed) return;
        console.error(e);
        setState("failed");
      });
    return () => {
      closed = true;
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [shots]);

  useEffect(() => sceneRef.current?.select(selected), [selected]);
  useEffect(() => sceneRef.current?.filter(only), [only, state]);

  const list = spots.filter((s) => !only || s.cls === only);
  const spot = selected === null ? null : spots[selected];
  const step = (by: number) => {
    const at = list.findIndex((s) => s.id === selected);
    setSelected(list[(at + by + list.length) % list.length].id);
  };

  return (
    <main className="face">
      <header className="face-top">
        <button type="button" className="link" onClick={onBack}>
          ← Back
        </button>
        <p className="demo-tag">{shots ? "Your photos, simulated spots" : "Example face, not your result"}</p>
      </header>

      <div className="face-stage" ref={hostRef}>
        {state !== "ready" && (
          <div className="face-wait" role="status">
            {state === "loading" ? (
              <div className="spin" aria-label="Loading the 3D face" />
            ) : (
              <p>The 3D face couldn't load. Check that your browser supports WebGL, then reload the page.</p>
            )}
          </div>
        )}
      </div>

      <section className="face-panel">
        {spot ? (
          <>
            <div className="face-title">
              <i style={{ background: ACNE[spot.cls].color }} />
              <div>
                <h1>{ACNE[spot.cls].label}</h1>
                <p className="muted">
                  {ACNE[spot.cls].alias} · {spot.place}
                </p>
              </div>
            </div>
            <p>
              <strong>{ACNE[spot.cls].look}.</strong> {ACNE[spot.cls].what}
            </p>
            <div className="face-nav">
              <button type="button" className="soft" onClick={() => step(-1)} aria-label="Previous spot">
                ←
              </button>
              <button type="button" className="soft grow" onClick={() => setSelected(null)}>
                Show whole face
              </button>
              <button type="button" className="soft" onClick={() => step(1)} aria-label="Next spot">
                →
              </button>
            </div>
          </>
        ) : (
          <>
            <h1>Tap a spot to see what it is</h1>
            <p className="muted">Drag to turn the face. Spots are larger than in real life.</p>
            <TypeChips spots={spots} only={only} onPick={setOnly} />
            <button type="button" disabled={state !== "ready"} onClick={() => setSelected(list[0].id)}>
              {only ? "See this type up close" : shots ? "See spots up close" : "Show me each type"}
            </button>
          </>
        )}
      </section>
    </main>
  );
}
