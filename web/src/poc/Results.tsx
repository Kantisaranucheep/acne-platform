import { useEffect, useMemo, useRef, useState } from "react";

import { ACNE, type AcneClass } from "./acne";
import { makeCanvas, SEGMENT_LABEL, SEGMENTS, tintedRegion, type Segment, type Shot } from "./regions";
import { simulateLesions, type Lesion } from "./simulate";
import TypeChips from "./TypeChips";

interface Props {
  shots: Shot[];
  onRetake: (segment: Segment) => void;
  onRestart: () => void;
  onOpenMyFace: () => void;
  onOpenExample: () => void;
}

export default function Results({ shots, onRetake, onRestart, onOpenMyFace, onOpenExample }: Props) {
  const [only, setOnly] = useState<AcneClass | null>(null);
  const views = useMemo(
    () =>
      SEGMENTS.flatMap((s) => {
        const shot = shots.find((x) => x.segment === s);
        return shot ? [{ shot, lesions: simulateLesions(shot) }] : [];
      }),
    [shots],
  );
  const all = views.flatMap((v) => v.lesions);

  return (
    <main className="poc-page wide">
      <header>
        <p className="demo-tag">Demo result: spots are simulated, not detected</p>
        <h1>{all.length} spots across 3 segments</h1>
        <p className="muted">Pick a type to show only those spots.</p>
      </header>

      <TypeChips spots={all} only={only} onPick={setOnly} />

      <section className="shots">
        {views.map(({ shot, lesions }) => (
          <article key={shot.segment}>
            <SegmentPhoto shot={shot} lesions={lesions} only={only} />
            <div className="shot-bar">
              <h2>
                {SEGMENT_LABEL[shot.segment]} <span>{lesions.length} spots</span>
              </h2>
              <button type="button" className="link" onClick={() => onRetake(shot.segment)}>
                Retake
              </button>
            </div>
          </article>
        ))}
      </section>

      <section className="next">
        <h2>See your face in 3D</h2>
        <p className="muted">Your 3 photos joined into one face you can turn around.</p>
        <button type="button" onClick={onOpenMyFace}>
          Open my 3D face
        </button>
        <button type="button" className="link" onClick={onOpenExample}>
          Learn the acne types on an example face
        </button>
        <button type="button" className="link" onClick={onRestart}>
          Retake all 3 photos
        </button>
      </section>
      <p className="fine">Your photos stay on this device. This demo isn't medical advice.</p>
    </main>
  );
}

const SIZE = 720;

interface PhotoProps {
  shot: Shot;
  lesions: Lesion[];
  only: AcneClass | null;
}

function SegmentPhoto({ shot, lesions, only }: PhotoProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const base = useMemo(() => cropSegment(shot), [shot]);

  useEffect(() => {
    const ctx = ref.current!.getContext("2d")!;
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.drawImage(base.canvas, 0, 0);
    for (const l of lesions) {
      if (only && l.cls !== only) continue;
      const ring = (color: string, width: number) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.arc((l.x - base.x) * base.k, (l.y - base.y) * base.k, Math.max(13, l.r * base.k), 0, Math.PI * 2);
        ctx.stroke();
      };
      ring("rgb(0 0 0 / 0.45)", 9);
      ring(ACNE[l.cls].color, 5);
    }
  }, [base, lesions, only]);

  return (
    <canvas
      ref={ref}
      width={SIZE}
      height={SIZE}
      role="img"
      aria-label={`${SEGMENT_LABEL[shot.segment]} photo with ${lesions.length} simulated spots`}
    />
  );
}

/** Square crop around the segment, with everything outside the segment faded. */
function cropSegment({ image, mask }: Shot) {
  const { width: w, height: h } = mask;
  const data = mask.getContext("2d")!.getImageData(0, 0, w, h).data;
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w; x += 2)
      if (data[(y * w + x) * 4 + 3] > 128) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  const side = Math.max(x1 - x0, y1 - y0, 10) * 1.12;
  const x = (x0 + x1 - side) / 2;
  const y = (y0 + y1 - side) / 2;
  const k = SIZE / side;

  const canvas = makeCanvas(SIZE, SIZE);
  const ctx = canvas.getContext("2d")!;
  const draw = (src: HTMLCanvasElement) => ctx.drawImage(src, -x * k, -y * k, w * k, h * k);
  // segment first, then the faded photo behind it
  draw(mask);
  ctx.globalCompositeOperation = "source-in";
  draw(image);
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "rgb(236 239 243 / 0.78)";
  ctx.fillRect(0, 0, SIZE, SIZE);
  draw(image);
  ctx.globalCompositeOperation = "source-over";
  draw(tintedRegion(mask, "#ffffff", 0, Math.max(1.5, side / 260)));
  return { canvas, x, y, k };
}
