# ASCII Portrait

An interactive digital art piece: one person, built entirely from thousands of ASCII characters, floating in a black void. Characters fly in from the edges of the screen to assemble the portrait, then react to your cursor or finger like a cloud of particles that remembers its shape.

Built with **Next.js (App Router)**, **TypeScript**, **Tailwind CSS** and a **WebGL** instanced renderer.

---

## Features

- **Background-free portrait:** only the subject is converted, the background stays pure black.
- **Photographic ASCII conversion:** adaptive tone stretching, local-contrast sharpening, edge detection and a 70-step character ramp.
- **Cinematic assembly:** characters arrive from the viewport edges and from nearby space along curved paths with easing, in a wave that starts at the centre.
- **Spring physics:** the cursor pushes, swirls and drags characters. They spring back to their exact home positions.
- **Fast:** all characters (~40k+) are drawn in a single GPU instanced draw call. No per-character DOM elements and no React re-renders during animation.
- **Responsive:** density adapts to desktop and mobile; touch interaction works.
- **Accessible motion:** `prefers-reduced-motion` skips the assembly animation and idle drift.
- **Caption:** a poetic line fades in under the portrait once it has assembled.

---

## Getting started

```bash
npm install
npm run dev
```

Open http://localhost:3000.

Production build:

```bash
npm run build
npm start
```

> Run `npm run build` before deploying. It type-checks the project, so it catches errors that `npm run dev` can miss.

---

## Changing the portrait

The renderer reads **`public/portrait.png`** and only cares about its **alpha channel** (transparent = background). Any PNG with a transparent background works. Just replace the file.

### Creating a cutout from a normal photo

A Python script removes the background using [rembg](https://github.com/danielgatis/rembg):

```bash
pip install "rembg[cpu]" pillow
python3 scripts/remove-bg.py public/portrait-original.jpg public/portrait.png
```

Or via npm: `npm run cutout` (uses `public/portrait-original.jpg` by default).

Tips for the best result:

- Use a photo with clear lighting on the face and a clean separation from the background.
- Always open the generated `portrait.png` and check the hair edges before running the site.
- You can also make the cutout in any editor (Photoshop, Photopea, remove.bg) and export a transparent PNG.

---

## Configuration

Tuning lives in `defaultConfig` in `lib/asciiEngine.ts`. You can also override values with the `config` prop in `app/page.tsx`:

```tsx
<AsciiPortrait src="/portrait.png" bottomInset={96} config={{ sharpen: 1.8, colsDesktop: 220 }} />
```

| Option | What it does | Default |
| --- | --- | --- |
| `ramp` | Characters ordered dark → bright | 70-character ramp |
| `colsDesktop` / `colsMobile` | Number of character columns (density) | `260` / `130` |
| `charAspect` | Cell height ÷ cell width (vertical packing) | `1.6` |
| `contrast` | Overall contrast (1 = neutral) | `1.25` |
| `gamma` | Below 1 brightens midtones | `0.8` |
| `floor` | Minimum brightness so dark hair stays visible | `0.12` |
| `sharpen` | Local contrast / facial detail | `1.5` |
| `edgeStrength` | Edge-detection boost | `0.5` |
| `alphaThreshold` | Cutout alpha below this is skipped | `0.45` |

Physics feel is set in `components/AsciiPortrait.tsx` (the `ParticleSystem` options): `radius`, `push`, `stiffness`, `damping`. Higher `stiffness` and `damping` feel tighter. Lower values feel floatier.

### Editing the caption

The text under the portrait is in `app/page.tsx`. Its fade-in timing and animation are in `app/globals.css` (`.caption-1`, `.caption-2`). The space reserved for it is the `bottomInset` prop (in pixels).

---

## Project structure

```
app/
  layout.tsx          Root layout (black background)
  page.tsx            Portrait + caption
  globals.css         Tailwind + caption animation
components/
  AsciiPortrait.tsx   WebGL renderer, input handling, resize logic
lib/
  asciiEngine.ts      Image -> ASCII conversion (tone mapping, sharpening, edges)
  particlePhysics.ts  Particle assembly path + spring/mouse physics
hooks/
  useAnimationLoop.ts requestAnimationFrame loop with cleanup
scripts/
  remove-bg.py        Background removal (rembg)
public/
  portrait.png        Transparent cutout used by the site
```

---

## How it works

1. **Crop:** the image is cropped to the bounding box of its non-transparent pixels so the subject fills the screen.
2. **Sample:** it is supersampled per character cell and averaged, weighted by alpha.
3. **Tone map:** the subject's own tonal range is stretched, an unsharp mask adds local contrast, and edges are boosted. The result picks a ramp character and an opacity for each cell.
4. **Assemble:** each particle gets a start point (viewport edge or nearby scatter), a delay and a duration, and travels along an eased arc to its home cell.
5. **Interact:** a spring offset sits on top of the assembly path. The cursor adds distance-based impulses, a slight swirl and velocity drag. Only cells near the cursor are checked, using the regular home grid as a spatial lookup.
6. **Render:** per-frame positions go to the GPU as instance data and are drawn from a glyph atlas texture in one call.

---

## Deployment

Works on any Next.js host. For Vercel, import the repo and deploy. No environment variables are needed.

Make sure `node_modules` and `.next` are in `.gitignore`, and that `npm run build` passes locally first.

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Build error: `Expected 5 arguments, but got 7` | `lib/particlePhysics.ts` is out of date. Make sure it matches the current version (its `step` method takes 7 arguments). |
| Black screen | Check the browser console. The site needs WebGL with instanced arrays. Also confirm `public/portrait.png` exists. |
| Laggy interaction | Lower `colsDesktop` (try `200`), and test with `npm run build && npm start` instead of dev mode. |
| Dark hair is hard to see | Raise `floor` (try `0.2`). |
| Face looks soft or noisy | Adjust `sharpen` (try `1.0`–`2.2`) and `contrast`. |
| Cutout has rough edges or leftover background | Re-run the cutout script, or clean the PNG in an image editor. |

---

## Browser support

Any modern browser with WebGL 1 and the `ANGLE_instanced_arrays` extension (all current desktop and mobile browsers).

---

Made by Ose, with love.
