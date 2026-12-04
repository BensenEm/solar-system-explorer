# Tasks

Decisions: sun-locked is the default frame when focusing a planet (switchable to inertial); manmade objects use a bundled,
dated TLE snapshot (offline); CC BY attribution is acceptable for textures (show an attribution line in the UI).
Constraint: must keep working from `file://` (no ES modules, no bundler: classic scripts sharing one namespace).

## Reference frame (design)
All data, orbits, layouts and tilts live in the J2000 ecliptic frame (Y = ecliptic north). The *frame* is a view setting:
`root.quaternion = inverse(frameBasis)` on top of the floating-origin translation; stars get the same rotation.
Frames: `inertial` (ecliptic), `sun-locked` (co-rotating with the focus-Sun line, ecliptic horizontal), `body-equatorial`.

## Phase 0: Object model  [done]
- [x] One registry entry per object: id, name, category (star|planet|moon|manmade|unknown), subtype, parent,
      physical (radius, tilt, rotation), motion provider, orientation provider, appearance, state (visible, showTrajectory).
- [x] Remove `kind` string mix, `eph=name` workaround, Earth-only special paths where they can be generalised.
- [x] Generic orientation: IAU pole + rotation rate for all planets (replaces fake `spin`).
- [x] Everything that loops bodies (labels, sidebar, focus, lineup) reads from the registry.

## Phase 1: Sidebar and visibility  [done]
- [x] Collapsible sidebar with category sections; sidebar itself hideable/extendable.
- [x] Per object: hide completely, show/hide trajectory. Global + per-category "all" switches, individual overrides.
- [x] Hidden objects drop out of labels, picking, collision logic (focusing a hidden object re-shows it). Persisted in localStorage (URL hash still open).

## Phase 2: Layouts / side-by-side  [done]
- [x] `line` mode generalised into layouts (true / line / grid) applied to the visible set; hiding objects in the sidebar chooses what is compared.
- [ ] Optional true-size vs uniform-size comparison (not done: touches labels, focus distances, guides).

## Phase 3: Reference frame  [done]
- [x] Frame matrix on root + stars, UI switch, presets ("View from the Sun", "Side-on") become frame + camera presets.
- [x] Re-check guides, day/night border, orbit-line hiding.

## Phase 4: Real photo textures
- [ ] NASA/USGS (public domain) or Solar System Scope (CC BY 4.0, attribution line). Data-URI `.js` per object, lazy-loaded, ~2k maps.
- [ ] Earth: clouds, city lights, ocean specular, atmosphere. Saturn ring texture + shadow.

## Phase 5: New content
- [x] Galilean moons (astronomy-engine, tidally locked); dwarf planets Ceres, Eris, Haumea, Makemake (Kepler elements from JPL SBDB, epoch JD 2461200.5; procedural textures, pole unknown -> no guides).
- [ ] Moons of Mars (Phobos, Deimos) and Saturn (Titan...) need orbital elements; asteroid + Kuiper belts (needs real data, e.g. an SBDB sample).
- [ ] Manmade: ISS, Hubble, Tiangong, probes (Voyager, JWST, Parker). TLE snapshot via satellite.js. No Starlink.
- [ ] Unknown: Planet Nine (hypothetical), 'Oumuamua, Borisov.

## Phase 6: Code structure
- [ ] Split main.js into data / model / frames / ui / render as classic scripts on one namespace.

### Phase 0 notes
- Registry lives at the top of `js/main.js` (`OBJECTS`, `CATEGORIES`, `byId`, `typeLabel`). `state.visible` / `state.trail` are already honoured by
  rendering, labels, picking and orbit lines; Phase 1 only needs UI.
- `orientAxes(o,date)` replaces the fake `spin`/`tilt`: Earth uses sidereal time, all others IAU pole + prime meridian (`Astronomy.RotationAxis`).
  Consequence: rotation only advances with the simulated date (paused = static), like Earth did before. Moon now rotates with its real libration/lock.
- Still Earth-specific (flag `features.guides`): axis/equator/terminator overlays and the seasons card. Generalising them belongs with Phase 3.

### Phase 3 notes
- Frame selector in the left panel ("View frame"); presets switch frame (Fixed view -> inertial, others -> sun-locked). Frame changes ease over 1.2 s.
- Verified numerically (Earth, solstices/equinoxes): sun-locked keeps Sun at +X while the axis leans +0.40 / 0 / -0.40 / 0 (toward Sun in June);
  inertial keeps the axis fixed while the Sun circles; body-equatorial keeps the axis vertical with the Sun at +-23.4 deg elevation.
- Guides + day/night border now exist on all planets and the Moon (tropics from real tilt). Visual check of close-ups is still pending: headless Edge
  (SwiftShader) draws nothing at close range even for the original commit, so this needs a look on a real GPU.
