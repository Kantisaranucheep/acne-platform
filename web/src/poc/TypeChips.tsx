import { ACNE, CLASSES, type AcneClass } from "./acne";

interface Props {
  spots: { cls: AcneClass }[];
  only: AcneClass | null;
  onPick: (cls: AcneClass | null) => void;
}

/** Lesion types with counts. Doubles as the legend and as a filter. */
export default function TypeChips({ spots, only, onPick }: Props) {
  return (
    <div className="chips">
      {CLASSES.map((c) => {
        const count = spots.filter((s) => s.cls === c).length;
        return (
          <button
            key={c}
            type="button"
            aria-pressed={only === c}
            disabled={count === 0}
            onClick={() => onPick(only === c ? null : c)}
          >
            <i style={{ background: ACNE[c].color }} />
            {ACNE[c].label}
            <b>{count}</b>
          </button>
        );
      })}
    </div>
  );
}
