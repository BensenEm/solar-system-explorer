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
- **Modes:** `S.mode` = `'true'` | `'line'`. `S.blend` eases between `b.orbitPos` and `b.linePos` (lineup layout).
- **Focus:** `focusOn(id)` starts a tween (log-space camera distance + focus position); `applyLimits()` sets
  OrbitControls min/max distance after it ends. Special ids: `whole`, `earthmoon`.
- **Labels** are HTML elements projected each frame (`updateLabels`) with greedy collision hiding.
- **Time & positions:** `S.ms` is the simulation clock (UTC ms, clamped to 1700-2200). Positions come from
  `vendor/astronomy.browser.min.js` (astronomy-engine, MIT): `helioPos` / `geoMoonPos` return EQJ vectors rotated to the
  ecliptic and then to three.js axes `(x, z_ecl, -y_ecl)` (`eqj2three`). Orbit lines are sampled from the ephemeris
  (planets: once, one period from load time; Moon: geocentric, rebuilt when the date moves >8 days). Pluto is slow to
  sample (~1.7 ms/call), hence 160 samples. "Time speed" is in days per real second; the date UI (slider = position in the
  year, season jump buttons, date input) pauses time when used.
- **Earth orientation:** `earthAxes(date)` builds body-fixed axes (X lon 0, Y lon 90E, Z north) from sidereal time and
  `Rotation_EQD_EQJ`, so axis tilt/precession and spin are real for any date. They are applied as a basis matrix to the
  Earth `tilt` group (`b.tiltG`) every frame; sphere UVs need local +x = lon 0, +y = north, +z = lon 90W, hence
  `makeBasis(X, Z, -Y)`. Other planets still use a fixed `tilt` and an arbitrary `spin`.
  Verified: subsolar latitude +-23.44 deg at the solstices, 0 at equinoxes, subsolar longitude ~0 at 12:00 UTC.
- **Earth guides** (`buildEarthGuides`): axis (red north / blue south), equator, tropics, polar circles, prime meridian
  are children of the Earth tilt group; the dashed orbit-plane normal is fixed in space. Toggle: `S.guides`.
  The Earth info card has live season rows (`liveHTML`) and "View from the Sun" / "Side-on" camera presets.
- **Textures** are procedural canvas textures (`TEX`) for everything except Earth, which uses NASA Blue Marble (public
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
