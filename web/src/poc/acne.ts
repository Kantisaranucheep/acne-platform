// The five lesion types and colours used by AcneDetNet (idea-test/acnedetnet-demo).

export type AcneClass = "closed_comedo" | "open_comedo" | "papule" | "pustule" | "nodule";

export interface AcneInfo {
  label: string;
  alias: string;
  color: string;
  look: string;
  what: string;
}

export const CLASSES: AcneClass[] = ["closed_comedo", "open_comedo", "papule", "pustule", "nodule"];

export const ACNE: Record<AcneClass, AcneInfo> = {
  closed_comedo: {
    label: "Closed comedo",
    alias: "Whitehead",
    color: "#00c8eb",
    look: "Small, pale, skin-coloured bump",
    what: "A pore blocked with oil and dead skin cells. The opening is covered by skin, so the plug stays pale.",
  },
  open_comedo: {
    label: "Open comedo",
    alias: "Blackhead",
    color: "#3c6eff",
    look: "Dark dot inside a pore",
    what: "A blocked pore that is open at the surface. The plug turns dark when it meets the air. It isn't dirt.",
  },
  papule: {
    label: "Papule",
    alias: "Small red bump",
    color: "#ff2d5f",
    look: "Small, solid red bump without a white tip",
    what: "A blocked pore that has become inflamed, so it looks red and can feel tender.",
  },
  pustule: {
    label: "Pustule",
    alias: "Pimple with pus",
    color: "#ffd60a",
    look: "Red bump with a white or yellow tip",
    what: "An inflamed bump with pus collected near the surface, which makes the pale tip.",
  },
  nodule: {
    label: "Nodule",
    alias: "Deep lump",
    color: "#be28e6",
    look: "Large, firm, dark red lump",
    what: "Inflammation deep under the skin. Nodules are larger than papules and are often painful.",
  },
};
