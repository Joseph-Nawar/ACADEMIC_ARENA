# Artwork integration specification (externally generated illustrations)

Status: for the first ChatGPT-produced assets. It extends
`avatar-artwork-spec.md`, which still governs the diversity, respect and
promotion rules.

**Division of work:**

- **The owner** produces images with ChatGPT image generation and editing.
- **Claude** validates, normalises, registers, previews and integrates them.

**Rules for every asset:**

- Nothing is generated at runtime.
- Every asset is reviewed by a person before it ships.

Workspace (git-ignored): `art-intake/`

| Folder | Contents |
|---|---|
| `reference-package/` | What to upload to ChatGPT |
| `inbox/` | Downloaded results go here |
| `candidates/` | Prepared files |
| `edits/` | Inspection pages for edits |
| `preview/` | The real app with the candidates in it |

## 1. What ChatGPT should deliver

### 1a. Entirely new characters (one person, two images)

| | Comic Original | 3D Cartoon |
|---|---|---|
| Canvas | **1024 × 1536** (portrait) | **1024 × 1024** (square) |
| Background | **Transparent PNG.** If that fails: a flat, solid **#00FF00** green, with no gradient, shadow or floor | Same |
| Framing | Waist, hip or thigh up; **cut off by the bottom edge**; three-quarter or front view | Upper body to the hips, cut off by the bottom edge, centred |
| Headroom and sides | At least 40 px of empty space above the hair or headwear and at both sides. **Nothing may touch the top or the sides**: no cropped hands, elbows or bags | Same; the figure spans about 70–85 % of the width |
| Figure size | Figure height at least 1000 px (use the canvas) | At least 500 px; ideally 900 px or more |
| Style | `style-comic-original.md` | `style-3d-cartoon.md` |
| Consistency | The **same person** in both: identical skin, hair, outfit, colours, accessories and aids. A mobility aid appears in **both** families | Same |

**Do not deliver:**

- text, logos, brands or flags;
- a background scene, ground shadow or drop shadow;
- a painted grey and white "transparency" checkerboard (the tools reject it);
- with the green fallback: no pure-green clothing or accessories on that
  character (use a transparent PNG instead);
- likenesses of real people.

**Portraits are not delivered separately.** The tools cut them from the full
figure:

- Comic: a 256 px transparent PNG.
- 3D: a 180 px JPEG on the production cream `#FBEBDC`, using the same fixed
  crop window as production.

So the face must be **unobstructed** in the full figure: no hand, cup or
camera in front of it, and the head turned less than 45°.

### 1b. Edits to existing characters (replacement layers)

These are used for garments, reward cosmetics and, later, hair or headwear on
an existing base.

1. **Start from the supplied production image**, in
   `reference-package/05-…` or `01-`/`02-`. Never start from a new
   generation.
2. **Change only the masked region.**
   - Use ChatGPT's selection or edit brush over the magenta area of the
     `*.guide.png`.
   - Or describe the region in words.
3. **Keep everything else identical:** the same pose, framing, canvas, face,
   hair, hands and other clothing.
   - The tools put the edit back by **scale and offset only**: no rotation,
     no warp.
   - A re-posed or re-framed figure is rejected.
4. **Output:**
   - the same aspect as the original: Comic 1024 × 1536, 3D 1024 × 1024;
   - transparent, or a flat #00FF00 background.
5. **The new garment must cover the old one.**
   - Its silhouette may be the same or larger. It cannot be smaller, or the
     old garment would show around it.
   - A narrower cut (for example, a vest instead of a jacket) needs a full
     new figure from section 1a, not a layer.

The tools then work as follows:

- They register the edit to the original.
- They keep the original pixels outside the editable region. A re-rendered
  face is therefore discarded, not shipped.
- They extract the garment as a layer in exact registration.
- They show an inspection page with six panels: original, as delivered,
  registered, layer, composite and difference.

### 1c. File names in `art-intake/inbox/`

- New characters:
  - `<key>__ink__v01.png`
  - `<key>__3d__v01.png`
- Edits:
  - `<base>-<family>__<item>__v01.png`, for example
    `omar-ink__elite-varsity__v01.png`
  - `omar-3d__elite-varsity__v01.png`
- Keys are 2–16 lowercase letters or digits, and never an existing key.
- Increase `vNN` for each retry. Never overwrite a version.

### 1d. Provenance (needed before approval)

For each accepted image, record:

- the date;
- that it was made with ChatGPT image generation;
- the conversation or link if available;
- that a person reviewed it for likeness, symbols and stereotypes.

The owner confirms that the image tool's terms allow university use,
modification and public display. Masters and retries stay outside the
repository.

## 2. What the tools produce (production delivery format, unchanged)

| File | Produced from | Size |
|---|---|---|
| `<key>-ink.png` | Comic figure trimmed to the figure, height-fitted, bottom-aligned, about 1 % headroom | 840 px high, aspect 0.60–0.85 |
| `<key>-face.png` | A crop window over the Comic figure | 256 × 256 RGBA |
| `<key>-3d.png` | 3D figure bottom-aligned, about 2.4 % headroom, centred | 418 × 418 RGBA |
| `<key>-3d-face.jpg` | The production 3D crop window (cx = head column, cy 145, size 262) on `#FBEBDC` | 180 × 180 JPEG |
| Edit layer | The registered edit inside the grown editable mask | The original's own canvas size |

These are exactly the formats the production asset gate
(`tests/frontend/avatar-assets.test.mjs`) enforces.

## 3. Masks and alignment for independently customisable features

- **One mask per base, family and editable region:**
  - `<stem>.<region>.edit-mask.png`: white = may change;
  - `<stem>.<region>.protected-mask.png`: white = must not change;
  - `<stem>.<region>.erased.png`: the original with the region made
    transparent (the format image-editing tools accept);
  - `<stem>.<region>.guide.png`: a magenta overlay, useful when painting
    ChatGPT's selection.
- **How masks are made:**
  - Comic: from a colour cluster, ink-line-bounded region fills and a
    morphological close.
  - 3D: from edge-aware fills.
  - 3D masks need a short hand pass before production; the first experiment
    can use them as they are.
- **Layer stacking:** the base image, then garment layers, then headwear and
  hair layers, then accessories.
  - Each layer has the base's exact canvas.
  - Rewards select a layer; ownership is enforced upstream (catalogue
    validator, BFF, database) and is unchanged.
- **Features that cannot be a layer on an existing base:** skin, face,
  build and anything that changes the silhouette inward. These are chosen as
  a *person* (a new character from section 1a).

## 4. Workflow

```bash
node scripts/art-intake/intake.mjs check art-intake/inbox/<file>.png --family ink   # quick verdict
node scripts/art-intake/intake.mjs character <key> --label MOOD --ink <file> --3d <file>
node scripts/art-intake/intake.mjs preview      # real demo build: board, studio, Campus Wins, desktop + phone
node scripts/art-intake/intake.mjs verify       # delivery formats, allowlists untouched, V2 + ownership rules
node scripts/art-intake/intake.mjs edit <name> --original <png> --edited <file> --mask <edit-mask>
node scripts/art-intake/intake.mjs status <key> approved                  # after review + provenance
node scripts/art-intake/intake.mjs promotion-draft                        # allowlist + SQL draft for the promotion PR
```

- **Overrides:** if a default portrait window is off, pass
  `--portrait-ink cx,cy,size` (pixels in the prepared file) and re-run.
- **Promotion** of approved characters follows `avatar-artwork-spec.md` §4:
  one PR per batch, all allowlists, a new append-only migration, the full
  test suites, a visual review and owner approval.
- **The intake tools never edit production files or migrations.**
