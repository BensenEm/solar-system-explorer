# Project notes for Claude Code

Static site, no bundler. three.js r128 and OrbitControls are vendored as classic scripts in `vendor/`
(OrbitControls is the pre-r148 `examples/js` build, which needs the global `THREE`). Keep it working from `file://`.

## Architecture (js/main.js, one IIFE)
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
  OrbitControls min/max distance after it ends. Special ids: `whole`, `earthmoon`.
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
- **Motion kinds:** `helio`/`geo` (astronomy-engine), `jmoon` (Galilean moons, `Astronomy.JupiterMoons`), `kepler` (JPL elements, ecliptic J2000, solved in `keplerPos`),
  `fixed` (Sun). Orient kinds: `earth`, `iau`, `locked` (parent's axis, lon 0 faces parent), `fixed` (unknown pole).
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
- **Stars** (`look.star = {teff, spots, gran, limb, glowPx}`, see `starMaterial`): shader surface (no texture) with blackbody colour from `teff`,
  a warp-flowed, churning simplex-noise granulation, starspots in latitude bands that drift/shear (differential rotation), limb darkening stronger in blue.
  Plus per star: `b.halo` = camera-facing quad with the corona shader (`coronaMaterial`: smooth glow + wandering streamers;
  works in star radii, `uRes` fades the structure out when the disc is a few px) and `b.spikes` =
  diffraction-cross sprite. Both are resized every frame by `updateStars`: the halo is 6 radii wide when resolved, never smaller than `glowPx` on screen;
  the spikes fade out as the disc resolves. **All star motion runs on the real clock (`uTime`), not the simulated date**, so it keeps moving when paused.
  A new star is just an `OBJECTS` entry with `look.star`.
  **Parked:** `js/experiments/star-flares.js` holds the removed 3D flare / "flare fur" system (not loaded; header explains how to re-integrate: 11 hooks + body). It looked
  cool but not like the real Sun. Do not delete it: it is meant to be improved later.
- **Sky backdrop:** real Yale Bright Star Catalogue (9,096 stars) packed by `tools/build-sky.js` into `data/sky.js` (`window.SKY_DATA`, base64, 6 bytes/star);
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
