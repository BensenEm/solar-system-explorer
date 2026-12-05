# Solar System Scale Explorer

An interactive 3D solar system (three.js r128, WebGL) for understanding comparative sizes and distances by zooming in and out.
Sun, 8 planets, Pluto (dwarf planet) and the Moon.

## Run
Built with [Astro](https://astro.build) (Node 22+). Opening files directly (`file://`) no longer works.

    npm install
    npm run dev          # http://localhost:5173
    npm run build        # static site in dist/ (deployed by .github/workflows/deploy.yml)

## Features
- **True scale** mode: real radii and real orbital distances (1 scene unit = 1,000 km).
- **Size lineup** mode: bodies in a row with true relative sizes.
- Focus/fly-to on any body (list, label or click); Esc/Home returns to the whole system.
- Live readout of screen width in km / Earth-widths / AU / light-travel time.
- **Real dates:** planets, Pluto and the Moon sit where they really are on the chosen date (1700-2200), on true
  elliptical orbits. Date slider (scrub the year), equinox/solstice jump buttons, date picker, speed from 1 hour/s to 100 days/s.
- **Seasons:** Earth has its real axial tilt and spin. Show the spin axis, equator, tropics, polar circles and prime
  meridian; live readout of where the Sun is overhead, northern/southern season and day length at 45 and 70 degrees;
  "View from the Sun" and "Side-on" camera presets.
- NASA Blue Marble surface for Earth.
- Orbit lines and labels toggles.

## Credits
- three.js r128 (MIT), astronomy-engine by Don Cross (MIT) in `vendor/`.
- Earth texture: NASA Blue Marble (public domain), via Wikimedia Commons.

## Layout
    public/css/style.css   explorer styling (responsive: side panel becomes a top strip < 820px)
    public/js/main.js      the explorer: data, scene, textures, UI, render loop
    public/vendor/    three.js r128 + OrbitControls + astronomy-engine (classic scripts, served as-is)
    public/textures/  planet textures as data-URI scripts, lazy-loaded by the explorer
    src/              Astro site: pages, layouts, components, i18n, content collections (see CLAUDE.md)

See `CLAUDE.md` for architecture notes and ideas for next steps.
