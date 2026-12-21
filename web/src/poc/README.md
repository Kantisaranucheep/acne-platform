# POC: guided face scan and 3D acne face

Frontend only, at `/poc`. No login, no API calls. Needs Node 20.19+ or 22.12+.

```
cd web
npm install
npm run dev          # this computer: http://localhost:5173/poc
npm run dev:phone    # phone on the same Wi-Fi: https://<computer-ip>:5173/poc
```

Phones only allow the camera over https, so `dev:phone` uses a self-signed certificate. Accept the
browser warning once. Open `/poc?debug` to see the pose values while scanning.

| File | What it does |
|---|---|
| `regions.ts` | 3-segment masks and pose, distance and light checks, from `idea-test/capture_prototype.py` |
| `vision.ts` | Loads the MediaPipe face landmarker and selfie segmenter |
| `Capture.tsx` | Camera guide and automatic capture |
| `simulate.ts` | **Made-up** lesions. Replace with the AcneDetNet response |
| `userFace.ts` | Builds the user's 3D face from the 3 photos and places spots on it |
| `exampleFace.ts` | Generic 3D head with a fixed set of spots |
| `faceViewer.ts`, `lesions3d.ts` | Shared 3D viewer, and the shape of each acne type |

"Left" and "right" always mean the person's own side.

`public/models/head.glb` is built by `tools/build_head.py` from MakeHuman assets (CC0).
