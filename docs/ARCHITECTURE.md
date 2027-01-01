# Architecture and technology choices

Researched and measured on 29 December 2026. Timings are from the development laptop: Intel Core Ultra 7 155U, integrated graphics, 16 GB RAM, Chrome.

## Flow

```
 gaze source ── dwell detector ──┬─ 0.8 s  freeze the frame, find the object's edge     local, about 45 ms
 (mouse now,                     ├─ 1.5 s  lean in, send one small crop to Gemini       1 model call
  eye tracker later)             └─ 2.4 s  lift the object out
                                                 │
   Gemini streams JSON, name first ──────────────┤
   as soon as the name is readable: Wikipedia, Wikidata, GBIF, iNaturalist,
   Open Food Facts, UPCitemdb, all at once ──────┤
                                                 ▼
              merge by topic ── score ── pick scene ── measure ── place around the outline
```

Moving away at any point before confirmation cancels everything, including the request.

## Where things live

| Module | Files |
|---|---|
| Camera, demo and imported sources | `src/world/feed.ts` |
| Opening files, studying films, playing them | `src/media/`, `src/ui/Player.tsx` |
| Following moving things | `src/vision/tracking/`, `src/attention/pursuit.ts` |
| Best frames and evidence | `src/vision/gallery.ts`, `src/vision/evidence.ts` |
| What was already recognised | `src/memory.ts` |
| Screen to frame mapping | `src/world/mapping.ts` |
| Gaze abstraction | `src/attention/gaze.ts` |
| Dwell detection | `src/attention/dwell.ts` |
| Segmentation, outline, cutout, accent | `src/vision/` |
| Session state | `src/session.ts` |
| Meanings, topics, categories | `shared/semantics.ts`, `shared/topics.ts` |
| Source quality, units, dates in text | `shared/sources.ts`, `shared/units.ts`, `shared/moments.ts` |
| Widgets and their detectors | `src/intel/widgets.ts`, `src/intel/derive.ts` |
| Scoring, choosing, scenes | `src/intel/score.ts`, `src/intel/compose.ts` |
| Modes and archetypes | `shared/modes.ts`, `src/intel/archetypes.ts` |
| What the app uses, and promotion | `src/intel/setup.ts` |
| Sandbox | `src/sandbox/`, `public/sandbox/`, `scripts/record-samples.ts` |
| Layout engine | `src/ui/layout.ts` |
| Component registry and scenes | `src/ui/shapes.tsx`, `src/ui/stages/` |
| Vision models and the second look | `server/vision/` |
| Pictures of neighbours | `server/pictures.ts` |
| Eye control | `src/attention/eyes/`, `src/ui/EyeSetup.tsx` |
| Data sources | `server/providers/`, listed in `server/retrieve.ts` |
| State of each service | `server/report.ts`, `src/intel/apis.ts`, `src/ui/Apis.tsx` |
| Playing and measuring songs | `src/music/` |

The server is one fetch-style handler with no framework. It runs inside Vite in development and behind `node:http` in production. The runtime dependencies are React, MediaPipe, d3-contour and a font. Following and importing added none, only a model file of 7.3 MB and MediaPipe's second runtime of 11 MB for the worker. The browser loads both with the first camera or film.

## Replacing the mouse with an eye tracker

Implement `GazeSource` in `src/attention/gaze.ts` and pass it to `World` and `Knowledge` in `src/App.tsx`:

- call `gaze({ x, y })` with screen positions, and `gaze(null)` when the eyes are closed or away
- call `cancel()` for a deliberate stop, such as a long blink
- set `radius` to the tracker's real error. Webcam trackers need far more than the mouse's 34 px

Facts, parts, alternatives and the map already respond to the same source.

## Segmentation

| Option | License | Size | Result on this laptop | Verdict |
|---|---|---|---|---|
| [MediaPipe Interactive Segmenter](https://developers.google.com/edge/mediapipe/solutions/vision/interactive_segmenter) 0.10.35, `magic_touch` | Apache-2.0 | 6 MB | **28 to 43 ms** on GPU, about 150 ms on CPU, clean edges on fur | **Used** |
| Same task, 1.5.0, new int8 model | Apache-2.0 | 30 MB | CPU run did not finish in 14 s, GPU run failed with "Segmentation failed" | Not usable here yet |
| [SlimSAM](https://github.com/czg1225/SlimSAM) through [Transformers.js](https://github.com/huggingface/transformers.js) | Apache-2.0 | 14 to 21 MB | Did not finish within a 16 s limit, on WebGPU or WASM | Rejected |
| [Segment Anything](https://github.com/facebookresearch/segment-anything), [SAM 2](https://github.com/facebookresearch/sam2) | Apache-2.0 | 145 MB and up | Not tested. Needs a Python service and in practice an NVIDIA GPU | Too heavy |
| [SAM 3](https://github.com/facebookresearch/sam3), [SAM3-Demo](https://github.com/PRITHIVSAKTHIUR/SAM3-Demo) | Custom or unstated | Larger | Not tested, same reason | Too heavy. Text prompts are its strength, and V.O.I.D uses a point |
| [EdgeTAM](https://github.com/facebookresearch/EdgeTAM) | Apache-2.0 | About 62 MB | Not tested | Worth a look for following moving objects in live video |

MediaPipe is pinned to 0.10 because of the second row. Test on real hardware before upgrading.

### When to trust an edge

The model gives a confidence for every pixel. A real edge is a thin line of doubt, while a guess is doubtful all over. `doubtOf` divides the undecided area by the object's. In 90 looks at the demo pictures, on 30 December 2026, clean cuts scored 0.01 to 0.13, and blobs or half objects 0.16 and up, so the limit is 0.15. A closer look then rescued the pot's handle, a leaf and a fox's legs, and did not rescue plain background.

### Undoing the light

The brightest things in the frame that could be white show the colour of the light, along the line from lamplight to blue sky. Tested on six pictures with known colours: in dim light the average colour error fell from about 22 to 3 to 6 on a scale of 100, and lamplight tints shrank 3 to 7 times where something white was in view. Without anything white, a tint stays.

### Tempo

`src/music/analyse.ts` finds the beat by autocorrelation of note onsets, in about 0.2 s per extract. On 13 well-known songs it was within 2 BPM of the published value 12 times, and gave half of it once.

## Following moving things

Measured on 31 December 2026, on the same laptop.

### Finding objects

All from MediaPipe's model store, Apache-2.0, run in a worker on a picture 640 px wide. The test picture was the demo's fox.

| Model | Size | GPU | CPU | Found | Verdict |
|---|---|---|---|---|---|
| EfficientDet-Lite0, float16 | 7.3 MB | **49 ms** | 131 ms | dog 0.75 | **Used** |
| EfficientDet-Lite0, int8 | 4.6 MB | 52 ms | 82 ms | Nothing on the GPU, dog 0.82 on the CPU | Not usable on the GPU |
| EfficientDet-Lite2, float16 | 12.1 MB | 76 ms | 383 ms | dog 0.86 | Too slow for what it adds |
| SSD MobileNet v2, float16 | 5.9 MB | 39 ms | 89 ms | dog 0.46 | Too unsure |

The fox became a dog because these models know 80 kinds of things. So their class is used to tell tracks apart and never shown.

### Between two searches

| Option | Verdict |
|---|---|
| Optical flow (Lucas and Kanade, three sizes, checked forwards and backwards), a Kalman filter per axis, matching by overlap and colour | **Used.** About 500 lines without a dependency, and it runs in unit tests |
| Detector in every frame | 49 ms leaves no time for anything else |
| OpenCV.js | About 8 MB for one function |
| ByteTrack, DeepSORT | Their idea of matching sure finds first is used. Their own appearance network would be a third model |
| [EdgeTAM](https://github.com/facebookresearch/EdgeTAM), SAM 2 | Not tested. 62 MB and up, and tracing the followed object with the segmenter already at hand takes about 45 ms, four times a second |

What moves without being known to the detector is found by comparing a frame with two earlier ones. What was only looked at is traced first and then followed the same way.

### What it costs

`npm run bench`, Chrome, one film at a time, while it plays:

| Film | Page | Followed | Flow | Detector | Delay, typical and slowest 5% | Worker busy |
|---|---|---|---|---|---|---|
| Cat that turns, camera in the hand, 24 fps | 60 fps | 20 fps | 9.4 ms | 45 ms | 20 and 76 ms | 35% |
| Cars from above, 12.5 fps | 60 fps | 13 fps | 2.1 ms | 44 ms | 10 and 64 ms | 11% |
| Bottles passing by, 30 fps | 60 fps | 27 fps | 4.0 ms | 46 ms | 10 and 59 ms | 23% |
| Flock of gulls, 25 fps | 60 fps | 17 fps | 18 ms | 47 ms | 65 and 121 ms | 40% |

- The page never took longer than 50 ms for a frame in any of them. Positions are carried on by the speed of the object for the time a result takes to arrive.
- Studying a film took 10 to 27 s for films of 13 to 40 s, in the background. Measured before studying had to wait until a film stands still.
- The first start of the models takes 1 to 5 s, while their programs are compiled for the graphics chip.
- Opening and closing a film 12 times leaves as much behind as doing it 3 times: two video elements. The graphics process holds about 1.1 GB with all models loaded, and does not grow.
- One real answer with three pictures of the cat cost 4,694 tokens read and 1,032 written.

### How well it works

A test film was made with a formula: a pot and a jar cross in front of a motionless fox, and pass behind a wall. Run alone, the drawn outline was typically 5 px beside the true position on a screen 1440 px wide, and 18 px in the worst twentieth. In three runs of three, the jar kept its number behind the wall.

There is no measurement of identity switches on real footage, because that needs films in which somebody marked every position.

### Kept simple on purpose

| Brief | Built | Why |
|---|---|---|
| Eleven track states | Six for sight. Selected, being identified and identified belong to the look | They answer different questions, and would multiply |
| Memory of the CPU and GPU in the metrics | Time per step, frames, delay, load of the worker, heap | Browsers do not report the others |
| Detection in imported photos | None | A photo stands still, so looking and tracing already pick out anything |
| Several modules for sources | One type in one file | Everything after it needs five functions |

## Gaze

| Option | License | Verdict |
|---|---|---|
| Mouse | | Default |
| MediaPipe Face Landmarker with our own calibration | Apache-2.0 | **Used** for eye control. Already a dependency, runs locally, 4 MB |
| [WebEyeTrack](https://github.com/RedForestAI/WebEyeTrack) | MIT | Next to try if accuracy is not enough. It would add TensorFlow.js. Active, runs in the browser, calibrates from a few samples |
| [WebGazer](https://github.com/brownhci/WebGazer) | GPL-3.0 | Avoid. The license spreads to the whole app, and since February 2026 its updates are no longer guaranteed |

## Vision model

Gemini Flash-Lite, called once per look with the object cropped to at most 640 px.

- `gemini-3.5-flash-lite` first, then `gemini-3.1-flash-lite`. Google's documentation lists shutdown of the second for May 2027 at the earliest.
- `gemini-2.5-flash` was shut down on 1 December 2026, so older tutorials no longer apply.
- Google does not publish free limits per model. It refers to [AI Studio](https://aistudio.google.com/rate-limit). Third-party guides from October 2026 report about 500 requests a day for Flash-Lite and 20 for full Flash, which is why Flash-Lite is used.
- **Search grounding is not free on Gemini 3 and newer.** V.O.I.D does not use it. Facts come from the sources below.
- **On the free tier, Google may use what you send to improve its products.** Only the cropped object and your context text are sent. Use a paid key for anything private.

Sources: [pricing](https://ai.google.dev/gemini-api/docs/pricing), [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits), [deprecations](https://ai.google.dev/gemini-api/docs/deprecations).

## Information sources

None needs a key.

| Source | Gives | Limits and terms |
|---|---|---|
| [Wikipedia](https://www.mediawiki.org/wiki/API:Main_page), [Wikidata](https://www.wikidata.org/wiki/Wikidata:Data_access) | Summary, maker, date, materials, size, lifespan | CC BY-SA text, CC0 data. Throttles bursts |
| [GBIF](https://techdocs.gbif.org/en/openapi/) | Range map, sightings, Red List status | Free. Datasets carry their own licenses |
| [iNaturalist](https://api.inaturalist.org/v1/docs/) | Family tree in plain names, photos | Photos are often **non-commercial**. Credit is shown |
| [Open Food Facts](https://openfoodfacts.github.io/openfoodfacts-server/api/) | Ingredients, Nutri-Score, alternatives | ODbL data, CC BY-SA photos. Its older search returned 503, so the newer search service is used |
| [Apple's search API](https://performance-partners.apple.com/search-api) | Songs with 30 second extracts, sleeves | About 20 requests a minute. Extracts are for promotion, so they are streamed, and the fact links to the album |
| [Iconify](https://iconify.design/docs/api/) | Silhouettes of objects, from nine open icon sets | Free. Each set has its own licence |
| [PhyloPic](https://www.phylopic.org/) | Silhouettes of species | Mostly CC0 or CC BY |
| [Deezer](https://developers.deezer.com/api) | The same, from another catalogue | No key for searching. Extracts expire after about 15 minutes |
| [MusicBrainz](https://musicbrainz.org/doc/MusicBrainz_API) | Editions, credits, samples | CC0 data. **One request a second**, and often slow |
| [PubChem](https://pubchem.ncbi.nlm.nih.gov/docs/pug-rest) | Molecule, elements, official hazard label | Public domain. Only asked when Wikidata has its number |
| [Wikimedia Commons](https://commons.wikimedia.org/wiki/Commons:API) | Films and recordings Wikidata names for exactly this thing | Free licences with credit. A small version is streamed |
| [UPCitemdb](https://www.upcitemdb.com/wp/docs/main/development/) | Prices | **100 lookups a day**. Prices can be years old, so their date is always shown |

Responses are cached on disk in `.cache` for a week. That takes a repeat lookup from 1.7 to 3.3 s down to about 0.1 s.

## Considered for the widgets

| Need | Option | Verdict |
|---|---|---|
| Molecules | RDKit.js, 3Dmol.js | Not used. PubChem sends the drawing's coordinates, and 40 lines draw them. A chemistry engine would add megabytes |
| Maps | MapLibre, Leaflet | Not used. One outline of the world and one mark answer the question, and a link opens OpenStreetMap |
| Charts, networks | D3 modules, Cytoscape | Not used. Each figure here is a few paths, and shares the look of the page |
| Dates in text | A second model call | Not used. A pattern finds years in sentences at no cost, and its mistakes can be tested |

## Changes from the brief

| Brief | Built | Why |
|---|---|---|
| Confirm at about 5 s | 2.4 s, with the 5 s timing kept as "Deliberate" | Finding the edge takes 45 ms, so 3 s of preparation is only waiting |
| Segment on confirmation | Segment at 0.8 s | The outline becomes the progress indicator |
| Identify on confirmation | Start at the lean-in | Hides model latency. A look abandoned after 1.5 s can cost one request |
| SAM or SAM 3 | MediaPipe | Runs locally in 30 ms with no server |
| Google Search | Open databases | No longer free, and databases give structured, citable values |
