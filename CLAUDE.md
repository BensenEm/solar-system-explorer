# Project notes for Claude Code

Astro static site (`npm run dev` -> http://localhost:5173, `npm run build` -> `dist/`). **`file://` is no longer supported** (dropped on purpose: a dev
server is required). The 3D explorer is still the original classic-script app: three.js r128, OrbitControls (pre-r148 `examples/js` build, needs the
global `THREE`), astronomy-engine and `js/main.js` live untouched in `public/` and are loaded with `<script is:inline>` by `src/components/Explorer.astro`.
Asset URLs are root-absolute (`/textures/..`, `/vendor/..`) because the explorer is served under every locale prefix (`/`, `/de/`, ...).

## Site structure (Astro, `src/`)
- **Routes:** one catch-all `src/pages/[...path].astro` generates every page in every locale: `/` explorer, `/objects/` index, `/<id>/` object page;
  non-English under `/<lang>/...` (en has no prefix). Locales: en, de, es, fr, id, pt (`src/i18n/locales.ts` + `astro.config.mjs`, keep in sync).
- **Content = two collections per object** (`src/content.config.ts`, validated by zod; cross-references checked at build in `src/lib/content.ts`):
  - `src/content/objects/<id>/data.yml`: language-neutral (category, parent, status stub|draft|reviewed, `facts` numbers, `missions`, `related`, `sources`).
  - `src/content/text/<id>/<locale>.yml`: translatable (`name`, `subtype`, `summary`, markdown `sections.<id>`, `missions.<missionId>` notes).
  - `<id>` must equal the object id in `OBJECTS` in `public/js/main.js` (not yet checked automatically).
- **Sections** (the page "categories") are listed in `src/lib/sections.ts`; a section shows only when the object has content for it. The mapping of
  sections to object types (star/planet/moon/manmade/unknown) is intentionally NOT defined yet. Numeric facts are registered in `src/lib/facts.ts`
  (units, formatting via `Intl`, "vs Earth" flag); labels are UI strings.
- **UI strings:** `src/i18n/ui.<locale>.json` (flat keys, `{placeholders}`); `useT(lang)` falls back to English per key. Only `ui.en.json` exists so far.
- **Fallback / SEO:** a page whose locale has no UI dictionary or no text is rendered in English, marked `noindex`, canonical -> the English URL, and
  excluded from hreflang (`SeoHead.astro`, `availableLocales`). Adding a translation = add the files; it becomes indexable automatically.
- **Explorer <-> pages:** `window.SSE` (injected by `Explorer.astro`) gives `main.js` the locale prefix, the ids that have pages and a few strings; the info
  panel shows a "Read more" link. Object pages link back with `/#focus=<id>` (handled at the end of `main.js`). The explorer's own dynamic strings
  (labels, info panel rows, readouts) are still hard-coded English in `main.js`: extracting them is the next i18n step.

## Architecture (public/js/main.js, one IIFE)
- **Units:** 1 scene unit = 1,000 km. Real radii (`r`, km) and orbit radii (`a`, km) live in the `BODIES` array.
- **Huge dynamic range** (Moon ~1.7 units up to Pluto's orbit ~5.9e6 units) is handled by:
  - `logarithmicDepthBuffer: true`, camera near 0.01 / far 1e8.
  - **Floating origin:** all bodies live under `root`; every frame `root.position = -focusPos`, so the focused body
    is at (0,0,0) and the camera orbits the origin. This avoids float32 jitter far from the Sun. Positions are
    computed in double precision on the CPU.
  - Stars follow the camera (`stars.position.copy(camera.position)`).
  - Orbit lines are hidden when the camera is very close to avoid float32 wobble in their vertices.
- **Layouts:** `S.mode` = `'true'` | `'line'` | `'grid'`. Line/grid place the *visible* objects (sidebar toggles pick the set) side by side at true
  relative sizes: `relayout()` fills `b.linePos` and `S.box`; `b.layPos` eases toward it; `S.blend` eases between `b.orbitPos` and `b.layPos`.
- **Focus:** `focusOn(id)` starts a tween (log-space camera distance + focus position); `applyLimits()` sets
  OrbitControls min/max distance after it ends. Special ids: `whole` and the planet+moons **systems** in `SYSTEMS` (`earthmoon`, `jupitersys`,
  `saturnsys`): the camera frames the planet plus its currently visible moons (`sysMoons`), so new moons join a system automatically.
- **Load defaults:** labels and orbit lines on; axis/equator guides and day/night border off. Play/pause toggle next to "Now" (`syncPlay`, remembers the last speed).
  The time box collapses to date + play/pause + speed (`UI.timeOpen`). The sidebar width is draggable via `#panelGrip` (`--pw`, `UI.panelW`, double-click resets).
- **Sidebar groups** (`CATEGORIES`): Stars, Planets, Moons and **Others** (= manmade + unknown merged; objects keep their own `category`, which still drives the
  dot colour and info rows). Moon rows show their planet as a small blue capitalised label (`.par`). The site's `/objects/` index uses the same groups.
- **Views group** (sidebar top, collapsible): "Whole system", subgroup "Planets and their moons" (`SYSTEMS`) and subgroup "Constellations" (`addSection`). **Constellations:** `public/data/constellations.js` (built by `tools/build-constellations.cjs` from d3-celestial, BSD-3: 89 stick figures whose vertices are matched to sky-star indices, with star names). `selectConst` highlights the member stars (`aHi` attribute, `uGlow` uniform), draws the lines (`constLines`, child of `stars`), labels it and turns the camera in place (`lookToward`/`S.look`: rotation about the focus at constant distance, no travel). The info panel lists the stars; clicking one turns towards it (`selectSkyStar`). Deep link `/#const=Ori`. **Star close-ups:** a few famous stars (Betelgeuse, Rigel, Alnilam, Antares, Deneb, Arcturus, Polaris, Vega, Sirius, Alpha Centauri A, Proxima) are `skystar(...)` entries (category star, `motion.kind 'sky'`, real R/Teff/mass from Wikipedia infoboxes, same `look.star` renderer as the Sun). They are drawn only while focused (`b.stale`), at `SKY_FAR` in their sky direction (not their real distance, shown as text). Moving between the solar system and a star (or between stars) is a **cut**, not a flight: `focusOn` fades (`.cutfade`), then `doFocus(id,true)` jumps focus and camera (the star is seen from the Sun side); in a star view everything else is hidden (`starMode`). In line/grid mode they are ordinary objects (true relative sizes, for comparison) but hidden by default (`state.visible:false`; sidebar eye toggles them on); the cut only applies in true-scale mode, where a focused star is shown regardless of its eye. Stars without a BSC position use `radec`. Selecting any other object clears the constellation (`doFocus` unless `keepConst`). The constellation star list opens a close-up for the stars marked with a dot (`starObj`). Granulation of giants/supergiants is still the generic model (cells far smaller than a real supergiant's).
- **Labels** are HTML elements projected each frame (`updateLabels`) with greedy collision hiding (text only: every object always keeps its
  dot, however tiny). Dot colour by category: star yellow, planet white, moon green, manmade red, unknown purple (`.lbl.cat-*` in the CSS).
- **Time & positions:** `S.ms` is the simulation clock (UTC ms, clamped to 1700-2200). Positions come from
  `vendor/astronomy.browser.min.js` (astronomy-engine, MIT): `relPos` (helio or geo, per `motion.kind`) returns EQJ vectors rotated to the
  ecliptic and then to three.js axes `(x, z_ecl, -y_ecl)` (`eqj2three`). Orbit lines are sampled from the ephemeris
  (planets: once, one period from load time; moons: relative to the parent, rebuilt when the date moves >0.3 periods). Pluto is slow to
  sample (~1.7 ms/call), hence 160 samples. "Time speed" is in days per real second; the date UI (slider = position in the
  year, season jump buttons, date input) pauses time when used.
- **Object registry:** every object is one `OBJECTS` entry (category star|planet|moon|manmade|unknown, `phys`, `motion`, `look`,
  `features`, `state`; schema documented above the array). `state.visible/trail` are user toggles (sidebar, persisted in localStorage
  key `sse.v1`) and are honoured by rendering, labels, picking and orbit lines. Parents must precede children in the array.
- **Motion kinds:** `helio`/`geo` (astronomy-engine), `jmoon` (Galilean moons, `Astronomy.JupiterMoons`), `pmoon` (moons of Saturn, Mars, Uranus, Neptune, Pluto: JPL Horizons osculating elements, epoch JD 2461200.5, planet-equatorial frame, J2 node/periapsis drift in `pmoonPos`; `PLANET_FIELD` holds R and J2). Photo maps: `look.photoUrl` (+ `fill:true` to fill the black unmapped hemisphere of Voyager maps, `fillGaps`), files in `public/textures/moons/` (NASA/JPL/USGS, DLR; public domain), `kepler` (JPL elements, ecliptic J2000, solved in `keplerPos`),
  `fixed` (Sun). Orient kinds: `earth`, `iau`, `locked` (parent's axis, lon 0 faces parent), `fixed` (unknown pole).
  `kepler` with `el.e >= 1` is a **hyperbolic** orbit (`interstellar()` helper, 'Oumuamua; elements `{e,q,i,om,w,tp}`, `tp` = JD of perihelion): `keplerPos` solves
  `M = e sinh H - H`; `motion.open` draws the orbit as an open `THREE.Line` sampled evenly in H (`fillOrbit`); `motion.maxAU` hides the object (`stale`) when it is
  farther from the Sun than that (at the 1700/2200 limits it would be ~1000+ AU). `look.shape [sx,sy,sz]` stretches the sphere (r = half the longest axis).
  Verified: vis-viva holds along the path, v_inf 26.4 km/s, 1.21 AU at the discovery date.
- **Orientation:** `orientAxes(o,date)` fills `o.ax` (X lon 0, Y lon 90E, Z north) for every object: Earth from sidereal time +
  `Rotation_EQD_EQJ` (precise), others from `Astronomy.RotationAxis` (IAU). Applied as basis `makeBasis(X,Z,-Y)` to `o.orient`
  (sphere UVs need local +x = lon 0, +y = north, +z = lon 90W). Rotation only advances with the simulated date.
- **View frame:** all data is ecliptic. `S.frame` = `sun` (default; focus object's Sun direction held at screen +X, so the axis sways over
  a year) | `inertial` | `body` (spin axis vertical). `frameQ` rotates `root` and `stars`; `root.position = -Q*focusPos`. Lineup mode and
  Sun/whole focus use no frame. Label projection and camera presets must convert world->view with `root.quaternion`.
- **Guides** (`buildGuides`, `features.guides`): axis, equator, tropics, polar circles, prime meridian and day/night border on every
  non-star body (tropics from the real axis tilt); twilight belt only with `features.twilight`; seasons card/presets with `features.seasons` (Earth).
  Toggles: `S.guides`, `S.term`.
- **Spin limiter** (`limitSpin`): rotation follows the simulated date, so the displayed spin (`o.axv`, used for the basis) chases the true angle
  (`o.ax`, used for readouts) at no more than `SPIN_CAP` deg per real second; at slow speeds / paused it equals the true angle.
- **Manmade** (`motion.kind 'tle'`): SGP4 via `vendor/satellite.min.js` from the dated TLE snapshot `data/tle.js` (ISS, Hubble, Tiangong); hidden
  (`o.stale`) when the date is >45 days from the TLE epoch. Drawn as a small 3D marker (`look.model 'sat'`) at real size, hence camera near = 1e-5.
- **Zoom toward the hovered object:** wheel-zooming in over another object calls `retarget(id)` (focus glides, camera distance kept via `tween.keepDist`);
  `pickNear` uses the projected label positions. Hover highlights the label.
- **Stars are data-driven, no artistic constants** (`look.star = {teff, mass, prot?}`, radius = `phys.r`; see the "stars" comment block and `starModel` in js/main.js). **Rule: never hand-pick a colour or
  a per-star look value; derive it from data.** Derived: colour = Planck spectrum x CIE 1931 -> linear sRGB (`starLinear`, `starRGB` = sRGB-encoded for sprites/corona/sky/sidebar dot; validated against
  the Planckian locus); granule size ~ Teff/g (g from mass and radius; Sun = 1000 km) and lifetime = size/convective speed; granulation = temperature perturbation field (domain-warped animated Worley noise), brightness per
  colour channel from the Planck law (`planckB`), amplitude `STAR_EPS` calibrated to the Sun\'s ~14% rms contrast using the measured pattern statistics `G_MEAN/G_RMS` (re-measure by rendering the raw field g if the pattern
  changes); limb darkening = grey atmosphere (Eddington-Barbier) per channel; starspots = discs on a jittered grid, umbra T from Berdyugina 2005, area fraction from the Rossby number (Wright 2011; no spots above the
  Kraft break; `prot` omitted = solar-like). Constants are either Sun calibrations (`STAR_SUN`) or display choices shared by all stars (`STAR_LIVE`, `STAR_EXPOSURE`, `STAR_GLOW_PX`). **True scale:** features smaller than a
  pixel are averaged (`res` from `fwidth`), so the Sun is smooth from afar and granulation appears when you zoom in; stars can be approached to 1.02 radii (`applyLimits`). Not modelled yet: faculae, prominences, differential rotation,
  convective blueshift; for giants the cell size is a linear extrapolation in scale height; spot coverage saturates at one spot per grid cell for very active stars; glow/corona strength is not physically calibrated.
  Plus per star: `b.halo` = camera-facing quad with the corona shader (`coronaMaterial`: smooth glow + wandering streamers, in the star colour (K-corona = scattered photosphere light);
  works in star radii, `uRes` fades the structure out when the disc is a few px) and `b.spikes` = diffraction-cross sprite, resized every frame by `updateStars`.
  **All star motion runs on the real clock (`uTime`), not the simulated date**, so it keeps moving when paused. A new star is just an `OBJECTS` entry with `look.star`.
  **Parked:** `js/experiments/star-flares.js` holds the removed 3D flare / "flare fur" system (not loaded; header explains how to re-integrate: 11 hooks + body). Do not delete it: it is meant to be improved later.
- **Sky backdrop:** real Yale Bright Star Catalogue (9,096 stars) packed by `tools/build-sky.cjs` into `data/sky.js` (`window.SKY_DATA`, base64, 6 bytes/star);
  J2000 positions via `eqj2three`, colour from B-V -> temperature -> `starRGB`, point size/brightness from magnitude (`skyMat`). Not precessed to the sim date.
  Falls back to random stars if the file is missing.
- **Textures** are procedural canvas textures (`TEX`) for everything except stars (shader) and Earth, which uses NASA Blue Marble (public
  domain, Wikimedia Commons "Whole world - land and oceans.jpg", 3840x1920) embedded as a base64 data URI in
  `textures/earth-texture.js`. A data URI (not a .jpg file) because Chrome blocks `file://` images as WebGL textures
  (CORS taint). The procedural Earth stays as fallback until it loads.
- Orbits are real ellipses from the ephemeris (not Kepler circles any more); Moon inclination/precession are real.

## Ideas / next steps
- Cloud layer, night-side city lights, ocean specular, atmosphere shader for Earth; real textures for other bodies
  (check licenses, e.g. Solar System Scope CC BY 4.0).
- Moons of Jupiter/Saturn/Mars, asteroid belt, Kuiper belt, other dwarf planets; real axial tilts/rotation for other planets.
- Moon tidal locking; share via URL hash (focus + mode + date).
- Saturn ring shadow.
- Scale ruler / "light-speed flyby" mode; share via URL hash (focus + mode).
- Split `main.js` into modules (data, textures, camera/focus, ui) and add Vite if a build step becomes useful.
