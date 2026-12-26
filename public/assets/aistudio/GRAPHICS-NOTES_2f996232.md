# EndlessCycling — graphics pass notes (storybook / low-poly)

## What the current version already does well

This is not a bare-bones scene. Vanilla three.js (no react-three-fiber),
React UI, procedural everything: terrain ribbon + patchwork valley, dry-stone
walls with coping stones, hedgerows, oaks/birches/pines, sheep, hay bales,
water, mountain ring, sky dome with volumetric clouds, weather, full
day/night atmosphere keyframes, ACES tone mapping, PCF soft shadows
(512/1024/2048 by preset), motion-blur/bloom composer, distance fog shader,
heavy instancing, quality presets. Atmosphere palettes are already tuned
toward saturated daylight and golden hour.

## Gap vs the inspiration images

1. **Too much micro-detail, not enough clean shape.** Leaf/bark/grass bump
   maps, multi-octave smooth canopies and detailed normal maps push it
   toward "detailed realism"; the inspiration is chunky facets, flat colour
   patches and soft rounded forms.
2. **ACES + neutral room IBL desaturate.** The RoomEnvironment image-based
   light greys the matte palette; there is no final colour grade, and the
   composer is bypassed when stationary, so any shader grade would pop.
3. **Smooth shading everywhere.** Mountains explicitly `flatShading: false`,
   terrain and canopies smooth — the opposite of the faceted low-poly art.
4. **All-green canopy palette.** Inspiration mixes green with autumn
   orange/amber accents for colour rhythm.
5. **Rider materials too glossy** (clearcoat kit, mirror helmet) vs the
   velvety matte children's-animation look. (No brand logos added — the
   inspiration kit logos are not copied; several inspiration images are
   watermarked stock, used as reference only.)

## What this patch changes (6 files, +~230/−~30 lines)

- **New `src/game/storybookStyle.ts`** — all tuning in one place: grade
  strength by daylight, canopy segment counts, autumn accent fraction and
  colours, deterministic foliage vertex jitter. Plus unit tests.
- **Colour grade** (`engine.ts`): CSS filter on the WebGL canvas
  (saturate 1.04 night → 1.20 day, gentle contrast/brightness, warm sepia
  in daylight). Applies identically on composer and direct-render paths,
  zero draw calls, HUD unaffected. Room IBL intensity roughly halved so
  matte colours stay saturated.
- **Faceted foliage** (`flora.ts`): canopy sphere segments 14×10 → 9×7
  (high) and 10×8 → 8×6 (medium) — roughly half the canopy triangles —
  flat-shaded leaf/bush materials, leaf bump halved, per-vertex colour
  jitter for patchy storybook facets, bushes chunkier + flat-shaded.
- **Autumn accents** (`flora.ts`): ~12% of broadleaf trees get warm
  orange/amber canopies (skipped on winter/coastal routes).
- **Faceted terrain + mountains** (`flora.ts`, `skyAndWeather.ts`):
  `flatShading: true` on terrain and mountain-ring materials; existing
  height/slope colour banding now reads as low-poly facets.
- **Matte rider** (`proRiderModel.ts`): kit/skin roughness up, normal-map
  strength down, helmet clearcoat softened. Proportions unchanged.

Performance: no new draw calls, no new assets, canopy/bush triangle counts
down; CSS filter is compositor work. Gameplay, weather and day/night
behaviour untouched.

## Tuning knobs

- Grade: `computeStorybookGrade` in `storybookStyle.ts` (saturation etc.).
- Canopy chunkiness: `STORYBOOK_CANOPY_SEGMENTS`.
- Autumn mix: `AUTUMN_ACCENT_TREE_FRACTION`, `AUTUMN_ACCENT_COLOURS`.
- Foliage patchiness: `foliageVertexJitter` range (0.90–1.10).

## Verification and limits

Changed files parse cleanly (Bun transpiler, parse-only). Patch verified
with `git apply` against a pristine copy of `src/` and diffed identical.
**Not** installed/built/run here (execution-risk block on running this
repo's code, same as EndlessHorizon) — Mike's CI (`npm run lint`, tests,
build) and a visual ride are the real check. Eyeball: grade strength at
midday vs dusk, terrain facet size on High, autumn fraction.

## Suggested next passes (priority order)

1. **Rider proportions** — bigger head/helmet, shorter torso, chunkier
   limbs toward the caricatured inspiration (medium effort, high impact;
   touches IK/pedal geometry, needs visual iteration).
2. **Puffy sprite clouds** — billboarded rounded cloud puffs in daylight
   to complement the volumetric sky (low effort, high impact).
3. **Seasonal palette switch** — spring/summer/autumn/winter canopy +
   terrain palettes reusing the accent system (low–medium, high impact).
4. **Water stylisation** — flat turquoise with white facet sparkle bands
   instead of reflective realism (medium, medium).
5. **GLB hero rider** — authored stylised rider/bike replacing code-built
   model (high effort, highest ceiling; keep triangle/draw-call budgets).
6. **Asset diet** — `public/` is ~31 MB; audit like the EndlessHorizon
   cleanup (low effort, load-time win).

## Apply

```bash
cd EndlessCycling
git checkout -b graphics-low-poly-pass
git apply graphics-low-poly-pass.patch
npm install --legacy-peer-deps   # or your usual install
npm run lint && npm run build
```

## Mountains pass — layered green fells (on top of graphics pass)

Mike's verdict on the first pass: the two background mountains (near
terrain hills + distant ring, worst on Highlands) read as smooth dark-grey
domes. Diagnosis: both had shaders painting dark granite by altitude —
the ring's fragment shader blended 72% fine-noise granite above ~52m, the
terrain shader turned rock from y≈38m and gentle slopes — plus grey biome
palettes (`fell: #5c5864` on Highland). Altitude-based grey is the opposite
of the references, where even high tops stay green and rock is small warm
crags on steep faces.

Changes:
- Distant ring rebuilt as two merged ridge layers in one mesh/draw call:
  near fells (430–720m) saturated greens with sunlit patches and warm
  brown-grey rock only where finite-difference slope is steep; far ridge
  (720–980m, 1.28× taller, phase-shifted into the near saddles) pre-hazed
  blue-purple. Ridgeline now multi-peak with real saddles. The fine-noise
  granite shader is deleted; colour is large flat-shaded vertex facets.
- Terrain hills: rock thresholds steepened (Highland slope 0.095→0.17,
  summit rock from y58 at 0.32 strength), rock colours warmed/lightened,
  fine grit noise coarsened and weakened.
- Biome palettes: Highland/Dales/Procedural fell colours green-olive,
  rock warm brown-grey; winter keeps snow with steep-face rock; coastal
  keeps pale cliffs.
- Tuning in `storybookStyle.ts`: `FELL_PALETTES` per biome, `FELL_TUNING`
  (rock slope start/full, far ridge height/phase), pure helpers
  `computeFellRockWeight` / `fellRidgeFactor` / `fellPatchNoise` + tests.
- Perf: same one draw call for the ring (~13.8k triangles for both
  layers), one shader program fewer, no textures added.

Eyeball: Highlands at midday (green fells, blue-purple far peaks, crags
only on steep faces) and at dusk (should stay readable, not near-black);
coastal west horizon still open sea; winter still snowy.

Apply (graphics pass already in):
```bash
cd EndlessCycling
git apply mountains-fells-pass.patch
npm run lint && npm run build
```

## Art techniques pass — Mike's painterly reference cards

All strengths live in `ART_TECHNIQUES` in `src/game/storybookStyle.ts`,
named after the technique on each card. Shader injection is in the new
`src/game/artTechniques.ts` (chains `onBeforeCompile` like distance fog,
runs on `outgoingLight` before `<opaque_fragment>` so aerial fog blends
over it; rider/peloton at 0.45 strength so kit stays readable).

| Mike's card | Implementation | Knob |
|---|---|---|
| Depth · overlap the silhouettes | Fell ring is now **three** merged ridge layers in the same one draw call: near fells (430–720m, darkest/most saturated) overlap a new mid ridge (580–860m, 1.14× taller, half-hazed) overlapping the far ridge (720–980m, 1.4×, lightest blue-purple). Phases offset so peaks sit in nearer saddles; clear value steps between layers. | `FELL_TUNING.midRidgeHeightScale`, `farRidgeHeightScale`, `farRidgePhase` |
| One jungle, six greens — base / sunlit / open shade / deep shade / distant / backlit | Hue-shifted lighting in shader: green-dominance-weighted, so autumn orange/snow/rock pass through. Sunlit greens → yellow + lighter; shade → blue; deep shade desaturates grey; distant handled by aerial fog; backlit canopies glow yellow-green looking towards the sun (up-facing ground excluded). Facet (derivative) normals so shifts follow flat shading. | `sunlitYellowShift`, `shadeBlueShift`, `deepShadeGrey`, `backlitGlow` |
| Sunlight · shift lit greens towards yellow | Same sunlit term, driven by sun direction + daylight from the atmosphere system. | `sunlitYellowShift` |
| Open shade · blue sky colours the shadows | Shade term tinted by atmosphere hemisphere sky colour (`uArtSkyColor`), so dawn/dusk/storm shade follows the sky. | `shadeBlueShift` |
| Distance · mix far hills towards the sky colour | Distance-fog aerial colour now mixes towards the actual sky (mid/horizon blend), lighter/greyer/bluer; fair-weather fog opacity cap raised (clear 0.40→0.48, sunny 0.32→0.38). | `distanceSkyMix` |
| Night · bring different colours closer together | Shader compression towards a common deep blue keeping luminance, driven by daylight factor; warm bright areas (headlight pool, lamps) resist so they keep contrast. Canvas grade now desaturates at night (0.88) instead of easing to 1.04. HUD unaffected (DOM). | `nightCompression`, `computeStorybookGrade` |
| Water · reflect the bank as well as the sky | Water shader reflection colour mixes sky with dark green bank/tree-line colour (biome woodland+meadow) in elongated ripple streaks: strong near coast/shore and on the narrow brook/loch, sky-only offshore/open water. Bank colour dims with daylight. | `bankReflection` |

Pure helpers + tests: `applySixGreens`, `greenDominance`,
`computeNightCompression`, `compressNightColour`,
`computeBankReflectionMix` (storybookStyle.test.ts) and shader-chain /
uniform-sync tests (artTechniques.test.ts). Verified numerically:
sunlit leaf (0.20,0.55,0.15)→(0.26,0.60,0.10) yellower; shade→
(0.24,0.51,0.26) bluer/greyer; autumn/snow unchanged; night lamp red
channel stays 0.93; bank mix 0.57 at shore, 0 open water.

Perf: no new draw calls (mid ridge merged, +~6.9k triangles in the ring),
no textures; per-fragment cost is a handful of ALU ops on standard
materials. Transparent materials (water/glass) skip the painterly pass —
water has its own bank-reflection term.

Verification/limits: parse-checked (Bun, parse-only), patch
`git apply --check` on the mountains-pass state, combined patch `git am`
verified onto origin/main. Not built/run here (execution-risk block).
Eyeball: midday greens sun vs shade side of trees, shade under trees
(blue, not black), far hills against sky, a night ride (palette unified
blue, headlight pool still warm), loch/brook shore (green streaks) vs
open water (sky).

Apply (mountains pass already in):
```bash
cd EndlessCycling
git apply art-techniques-pass.patch
npm run lint && npm run build
```
Combined from clean main: `git am graphics-mountains-art-combined.patch`.

## Coastal landmarks pass (Keiss Castle + Duncansby Stacks)

Mike's screenshot vs his references (Keiss Castle, Duncansby Stacks):
stacks were smooth brown cones in brick texture with white foam discs
(termite mounds); the castle was a dark brick block with crenellations on
a floating bright-green plinth. Diagnosis: the stone/brick texture map on
a tapered cylinder profile, golden-ochre-only vertex colours (no strata
bands, no grass), a perfect RingGeometry foam disc, and a turf cylinder
(r=11.2) wider than the cliff top beneath it — hence the overhanging
plinth with the cliff poking out underneath.

What changed (`coastalLandmarks.ts`, tuning in `COASTAL_LANDMARK_STYLE`):

- **Sea stacks**: rebuilt as stacked jittered facet rings following ledged
  profiles (`seaStackProfile`: spire / broad / shard variants — broad base,
  shoulder ledge, taper; not cones). Horizontal strata vertex colours
  (dark brown / rust / olive / grey-brown bands every 2.4 m, deterministic
  per height), dark wet band at the waterline, green grass cap and ledge
  shelves. Foam is an irregular broken collar, opacity 0.42, vertex-colour
  variation — no white disc. Skerries use the same builder at small scale.
- **Castle**: one merged vertex-coloured mesh — tall narrow tower house,
  twin corner turrets with jagged broken (roofless) tops, stepped broken
  wall heads, gable stub, small dark window openings at several levels
  including one tall opening, moss at base and on wall tops, ruined
  barmkin wall stepping down landward. Weathered grey-brown stone palette,
  no brick texture, no crenellations.
- **Promontory**: stratified cliff (same bands as stacks), grass top disc
  inset exactly to the cliff edge, base buried below the waterline, plus
  a grass bank descending landward to the sampled terrain height so the
  castle sits in the landscape. Floating plinth gone.
- **Coastal terrain cliffs** (`flora.ts`): steep coastal faces now get
  horizontal strata banding in the same palette + dark wet waterline band,
  replacing pale chalk; green tops unchanged.
- Materials are plain MeshStandardMaterial + vertex colours, so painterly
  art techniques / night compression / distance fog apply as before.
  Placement, recycling and village/harbour untouched.

Perf: castle+promontory+bank+foam = 4 draw calls (was ~20 small meshes);
stacks 3 meshes + 3 foam + 9 skerries. No new textures; brick texture no
longer used by castle/stacks (harbour stone still uses it).

Tests: `seaStackProfile` ledge/blunt-top assertions, strata band
determinism/cycling (storybookStyle.test.ts); castle/stacks have no
texture map, vertex colours present, merged mesh counts
(coastalLandmarks.test.ts).

Verification/limits: parse-checked (Bun, parse-only), facet winding
checked numerically (outward normals), patch `git apply --check` on the
art-techniques state, combined `git am` onto origin/main. Not built/run
here (execution-risk block). Eyeball: castle silhouette (broken turrets,
gable, windows) and base join into the grass; stack strata bands, green
caps and foam at the waterline; the same view at dusk (night compression,
not a black block).

Apply (art techniques pass already in):
```bash
cd EndlessCycling
git apply coastal-landmarks-pass.patch
npm run lint && npm run build
```
Combined from clean main: `git am graphics-mountains-art-coastal-combined.patch`.

## Cliff faces (Malham limestone pass)

Diagnosis: the striped curtain was literal sine waves in the terrain
shader (`sin(y*2.1)` fracture seams + `sin(y*1.45)` strata) over a
smooth 9 m-cell heightfield — regular grey stripes on a smooth wall.

- **Colour** (`flora.ts` terrain shader, palettes in `CLIFF_PALETTES`):
  irregular bedding bands (noise-warped height, per-band hashed
  contrast, dark bedding-plane seams), vertical joint streaks, block
  facet tone cells, weathering stains, grass benches/ledges and gully
  streaks, scree at the foot. Dales = pale grey limestone, Coastal =
  red-brown strata + wet waterline band, Highland = warm crag.
- **Geometry** (`cliffFace.ts`): merged buttress blocks with ledged
  courses and grass bench tops, ledge bushes and scree fans scattered
  over steep faces (240/150/70 by quality, one draw call), kept 15 m
  clear of the road. Visual only — heights/gameplay untouched.
- Tuning: `CLIFF_PALETTES`, `CLIFF_TUNING` in `storybookStyle.ts`.
- Eyeball: the Dales cliff wall (blocky beds, joints, grass benches,
  scree foot, broken top lip), Coastal cliff strata, dusk readability.
