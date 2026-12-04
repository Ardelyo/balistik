# Phase 4 — Visual & Physics Overhaul (Realism + Mobile)

## 1. Review of the previous build

| Area | Finding | Impact |
|---|---|---|
| Particles | `THREE.PointsMaterial` with no texture. The per-particle `size` attribute is ignored, so every particle is a flat additive **square** of size 1. Smoke uses additive blending, so it glows instead of occluding. | Biggest visual problem: no real smoke, explosions look like confetti |
| Missile physics | The "burn" phase applies **no thrust**. Missiles leave the tube at full speed like artillery shells, which is not how a ballistic missile flies | Unrealistic flight |
| Launcher | MLRS-style box launcher made of 6 boxes and 12 tubes, Phong materials, no detail | "Truck" looks like placeholder art |
| Sky | Procedural gradient. Stars are hashed pixels that flicker/alias, and there is no Milky Way or moon | Night sky looks flat |
| Terrain | Flat-shaded colour ramp, no textures, no damage | No sense of scale, explosions leave no mark |
| Explosion | Additive points plus 2 lights. No smoke column, shockwave, debris, crater or damage | Not physical |
| Audio | MP3s sit in the repo root and are fetched from `/…mp3`, so they are missing from `vite build` output | Silent production build |
| Three.js | r128 (2021). No modern colour management, PBR light units or post-processing addons | Limits fidelity |
| Mobile | Pointer-lock + WASD only, 240px map, 7–9px text, no touch | Unusable on phones |
| Timing | `setInterval`/`setTimeout` drive the launch, so it desyncs when the tab is throttled | Fragile |

## 2. Reference research (real launches and impacts, night photography)

* **Solid-motor exhaust** is white-hot near the nozzle (luminous Al₂O₃ particles). It over-exposes to white in photos and video, then shades to yellow/orange. The smoke trail is thick white/grey and stays for minutes.
* **At night the exhaust lights its own smoke from inside.** The column near the missile glows orange, and further back it fades to an unlit blue-grey silhouette against the stars. The launch site and launcher are flooded with flickering orange light.
* **Upper-level wind shear** twists the persisting trail into zig-zags or corkscrews.
* **Twilight phenomenon ("space jellyfish")**: 30–60 min before sunrise or after sunset, the high-altitude plume is still in sunlight while the ground is dark. Lower air pressure makes the plume expand enormously, and it glows blue-white against a dark sky.
* **Reentry vehicles** appear as meteor-like glowing streaks. The heatshield glows orange-white from compression heating and leaves a short ionised trail. At night they are visible from very far away.
* **HE detonation**: a sharp hemispherical fireball (≈100 ms), then the shock front detaches from the fireball. After that come a ground dust skirt, ejecta thrown on ballistic arcs, a buoyant fireball that rises and turns into dark smoke, and a lingering dust/smoke column. The sound arrives after `distance / c`.

Sources: Wikipedia "Twilight phenomenon", "Space jellyfish"; NASA APOD 2026-03-19; USAF Minuteman III test imagery; IDA "Visible signatures of hypersonic reentry" (2015); Beirut fireball analysis (arXiv 2010.13537).

## 3. Downloaded / generated assets (`public/assets/`)

* `stars_milky_way_{2k,4k}.jpg` and `moon.jpg`: Solar System Scope (CC BY 4.0), based on ESO/NASA data.
* Terrain PBR: `dry_ground_rocks`, `aerial_sand` and `burned_ground_01` (Poly Haven, CC0), down-sampled to 1k for mobile.
* `smoke_atlas.png`, `fire_atlas.png`, `glow.png`, `flare.png` and `scorch.png`: generated offline (domain-warped fBm).
* Audio moved to `public/assets/audio/` so the build ships it.

## 4. Architecture

```
src/
  main.js                 boot, loop, wiring
  game/config.js          constants, terrain height incl. craters
  engine/quality.js       device detection, presets, adaptive resolution
  engine/assets.js        texture loading with progress
  engine/sky.js           Preetham scattering sky + real star map + moon + moonlight
  engine/terrain.js       PBR terrain, damage (scorch) texture, crater deformation, rocks
  engine/post.js          EffectComposer + UnrealBloom + OutputPass
  engine/lightPool.js     fixed pool of point lights (no shader recompiles)
  engine/audio.js         positional audio, speed-of-sound delay
  game/particles.js       instanced billboard particles: lit alpha smoke + additive fire
  game/missile.js         model, powered flight + Vg guidance, staging, reentry, exhaust
  game/launcher.js        8x8 TEL: jacks, erector, hydraulics, launch table, reload
  game/explosions.js      fireball, shock, dust skirt, ejecta, crater, scorch, damage
  game/debris.js          rigid-body chunks with bounce/friction
  game/targets.js         destructible compounds (buildings, hangars, fuel tanks, radar)
  ui/hud.js               HUD, telemetry, buttons
  ui/tacticalMap.js       map with structures, targets, tracks
  ui/controls.js          desktop (pointer-lock, WASD) + touch (joystick, drag, pinch)
```

### Flight model
1. Vertical lift-off from the erected TEL (thrust/weight ≈ 2.6).
2. Pitch-over with **velocity-to-be-gained (Vg) steering**: thrust points along `v_required − v`, with gravity compensation and a turn-rate limit.
3. **Thrust termination** when |Vg| ≈ 0 (this is how real ballistic missiles set range).
4. Stage separation: the booster tumbles and burns up or impacts. The RV coasts on an exponential-atmosphere drag model.
5. Reentry heating ∝ ρ·v³ drives the RV glow and plasma trail. A limited-g terminal manoeuvre corrects residual error, and the salvo spread produces a CEP.

### Explosion model
Flash (light + bloom) → fireball (drag-decelerated, blackbody-cooled, buoyant) → shock shell + ground dust skirt expanding at the speed of sound → ejecta and sparks on ballistic arcs → smoke column advected by altitude wind → crater deformation + scorch decal → overpressure ∝ W/r³ damages structures (fracture into rigid chunks, secondary fuel-tank explosions) → delayed sound + camera shake when the shock reaches the camera.

### Mobile
Auto quality preset (DPR cap, particle budget, bloom resolution, shadow size, terrain segments) plus adaptive DPR from frame time. Touch controls: left joystick, drag-to-look, pinch zoom. Map is a full-screen sheet on phones. 44px touch targets, safe-area insets, `touch-action: none`.
