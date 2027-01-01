# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

V.O.I.D lets you look at an object through a camera (the mouse stands in for gaze). Dwelling on it selects it, lifts it out of the frame and sets sourced information around its outline. Priorities, in order: the dynamic UI, a seamless path from attention to discovery, reusing existing CV tech, information fitted to category and viewer. Every decision should be **cheap, fast and fun**: free data sources, one model call per look (a second only when the name is doubtful), local processing.

## Commands

```
npm run dev                                  # app and API in one process, http://localhost:5173 (PORT overrides)
npm run sandbox                              # the same with the sandbox at /sandbox
npm run build                                # typecheck, then build, without the sandbox
npm run build-pages                          # the online demo for GitHub Pages, into dist-pages
npm start                                    # serve dist/ and the API
npm run typecheck                            # there is no linter
npm test                                     # all unit tests
npx vitest run tests/layout.test.ts          # one file
npx vitest run -t "part of a test name"      # one test
npm run e2e                                  # build the app and the sandbox, then all browser checks
node e2e/run.mjs mirrored                    # browser checks whose name contains one of the texts; tests the existing dist/, dist-sandbox/ and dist-pages/, so build all three first
npm run bench                                # cost of following things, on real footage fetched into .cache/clips; name films or "memory"
npm run record-demo                          # rebuild public/demo from live sources
npm run record-samples -- [id ...]            # rebuild public/sandbox, all or only the samples named
```

- Node 22.18 or newer: the server and scripts run `.ts` files directly, with no build step. Only erasable TypeScript syntax works (no enums or parameter properties), and relative imports need their `.ts`/`.tsx` extension.
- E2E drives installed Chrome (`VOID_BROWSER=msedge` for Edge) with a fake camera and a mock Gemini. Some checks call the live data sources, so they need a connection. At most three run at once, because GPU contention breaks dwell timing. `voidTracks()`, `voidThreads()`, `voidStudied()` and `voidMetrics()` in the console show what is followed. Every film in `e2e/clips` gets its own playback check, but git ignores all except the two made from the demo pictures: never commit a film without a known licence, and list every added picture in `CREDITS.md`. Screenshots go to `e2e/shots`.
- `.env` holds `GEMINI_API_KEY` or `ANTHROPIC_API_KEY`; `VISION_PROVIDER` picks one when both are set. `.env.example` lists the optional model settings. An already-set variable wins over `.env`, even when empty; E2E relies on this to stay off the real key.
- Without a key, the demo and typing a name still work.

## Architecture

```
GazeSource → Pursuit (dwell) → still: Session.hold (freeze frame, segment locally or cut a frame)
                             → moving: Session.chase (follow it, collect frames) → Session.catch (the best one) → [Session.ask if the edge is doubtful] → Session.identify (POST crop) → Session.confirm
server: vision model streams JSON (what is visible, whether it is clear, then the name) → name readable → all matching PROVIDERS in parallel → NDJSON VoiEvents
client: merge by topic → compose facts → detect widgets → score → choose scene → take the best → measure blocks → arrange around the outline
```

- `shared/types.ts` is the contract between server and client: `Fact`, the `Value` shapes and `VoiEvent`.
- **Meaning and form are separate.** `Value['shape']` decides how a fact is drawn. Its topic's `type` and `about` (`shared/semantics.ts`, `shared/topics.ts`) decide whom it interests.
- **Four kinds of doubt, never mixed**: source quality (`shared/sources.ts`), how surely a record belongs to the object (`Fact.confidence`), how surely the object was recognised (`Identity.confidence`), age of the data (`Fact.asOf`).
- **Linked sources** (`LINKED` in `server/retrieve.ts`): asked only when Wikidata holds their number for this exact thing, such as a PubChem number or a film on Commons. Exact, no wasted request, and no category needed.
- `server/handler.ts` is one fetch-style handler. Vite middleware serves it in development, `server/start.ts` in production.
- **Only its own page may ask** (`isOwnPage` in `server/node-adapter.ts`): without it, any website open in the same browser could spend the viewer's key.
- `server/vision/` is model-neutral. `answer.ts` holds the prompt, schema and reader; `gemini.ts` and `claude.ts` are thin adapters behind `VisionService` in `model.ts`.
- **Second look** (`server/vision/check.ts`): a poor picture, low confidence, or any species triggers a scored contest between names, run beside the first answer. Code decides in `judge`, not the model. A replaced name is sent as an `identity` event with `replaces`, which drops every earlier fact.
- **No guessing** (`isGuess`, `mustWait`, `survives` in `server/vision/check.ts`): an unclear picture or a low confidence ends in an `unclear` error that says what can be seen. With a poor picture everything is held back until the second look agrees, except an angry or threatening mood.
- **`CONTEXT`** in `server/vision/answer.ts` tells every model that it serves an AR viewer: name what a screen, poster or sleeve shows, and put the carrier in `shownOn`. People are never named by their face, only by text in the picture.
- **Mood**: a top-level field of the answer, for people and animals really present. From "tense" up, its advice is always in view.
- **Light** (`src/vision/light.ts`): the viewer's cutout is corrected with the light read from the whole frame. `useColours` lets a known picture refine the palette only when its colours already agree.
- **Size** (`src/ui/Size.tsx`): the own outline when `subject.complete`, otherwise a silhouette (`figure` event, from PhyloPic or Iconify), otherwise a box. A person is always a whole figure.
- **Following by looking** (`src/ui/useAttention.ts`, the follow callback in `Knowledge.tsx`): resting on a `data-fact` opens it, and resting longer follows it. Whatever animates (`LIVELY`) waits 500 ms before it reacts, text only 170, so that passing over things sets nothing in motion. When `open` changes, an effect in `Knowledge` withdraws offers, and `Film` pauses itself. Sound and voice play on, and `useEnding` marks the look back that stops them.
- **Taking along** (`src/ui/Offer.tsx`, `src/ui/take.ts`): a long look at the object (`Hold`, clipped to its outline) or a colour offers to copy or save it. Only for the viewer's own picture.
- **Large film** (`src/ui/Film.tsx`): grows by a transform around its own place, so the layout is not measured again and the gaze stays on it.
- **Pictures** (`server/pictures.ts`): `picturesFor` finds one per neighbour (Wikipedia by exact title, then Commons, then Openverse, sent as `pictures`). `viewsOf` finds others of the thing itself (its article, then a Commons search, sent as `views`). `Session.show` puts one in the object's place. That happens by itself only when the viewer's picture is poor or the thing is a record, and never after the viewer has chosen.
- **Picking out** (`src/vision/subject.ts`): `liftSubject` traces an edge, `frameSubject` cuts a circle or square around the gaze. `doubtOf` measures how undecided a mask is. A doubtful one gets a closer look at 70% and 45% of the frame, and only then does the viewer get asked. The client sends `framed`, which changes the prompt and the crop.
- **Sources** (`src/world/feed.ts`): `Feed` is a camera, a demo, an imported image or an imported film. Everything after it asks `moves`, `isImported`, `feedSize`, `snapshot` or `secondsIn`, never which kind it is. A camera covers the view, an import is contained in it and can be zoomed, all through the one `cover` rect.
- **Following** (`src/vision/tracking/`): `Watcher` on the page sends one frame at a time to `worker.ts`. `Perception` decides what each frame is worth: optical flow always, the detector a few times a second, tracing only for what is looked at, and never both models for one frame. `Tracker` holds the numbers. All but the worker is free of DOM and models, and `tests/tracking.test.ts` replays painted films on it.
- **A look at something moving** (`src/attention/pursuit.ts`): the dwell belongs to a track. It waits while that is out of sight, and never changes to a neighbour. What the detector does not know is seeded by tracing under the gaze (`Watcher.follow`).
- **Frames as evidence** (`src/vision/gallery.ts`, `evidence.ts`): the clearest frame is lifted out. Up to two that differ enough go along as `more`, which switches the server to `SCHEMA_FOR_FRAMES`. The `seen` fact says in its label whether it was seen or concluded, and when.
- **Films** (`src/media/film.ts`): studied on a second video element, in parts of 75 s, only while the film stands still and nobody is choosing anything. `threads.ts` turns the finds into threads and joins pieces only without doubt. A thing without a thread gets one through `Film.trace` once it was looked at.
- **Playing** (`src/ui/Player.tsx`): the only owner of play and pause. Play, pause, watch again, and sound when there is some; no timeline. `data-film='quiet'` on the root lets everything over the picture leave. A film starts once `Watcher.prepare` is done, which begins when the file window opens or a film is dragged in.
- **Memory** (`src/memory.ts`): a finished look is kept by `Where` and used again without a request. `Session.again` asks anew. After a jump in a film, track numbers mean nothing and are dropped.
- **Files** (`src/media/import.ts`): `sniff` goes by content, never by name. `LIMITS` holds every limit. `discard` gives back decoder and memory.
- **Services on screen**: every call goes through `reported` in `server/report.ts` and ends in a `source` event. `getJson` notes failures even when the caller catches them, so a job that carried on shows as `partial`. Use `borrowed` for an answer another service is responsible for. `src/intel/apis.ts` merges jobs by service name.
- **Cut answers**: Gemini sometimes ends a stream halfway with status 200 and no `finishReason`. The adapter throws `CutShort`, and the next model writes only the missing topics under the same name.
- **Music** (`server/providers/music.ts`, `src/music/`): songs and sleeves from Apple Music and Deezer, editions and credits from MusicBrainz. The browser plays the extracts and measures their tempo.
- **Eye control** (`src/attention/eyes/`): MediaPipe face landmarks → features → ridge regression from a 13-dot calibration → smoothing → snapping to the nearest target. It is a normal `GazeSource`.
- `src/session.ts` owns all state for a look, with no DOM. Phases are `look`, `hold` and `known`. Leaving before confirmation aborts everything, including the request. Following an alternative pushes onto a trail so Esc can go back.
- Identification starts at the lean-in, before confirmation, to hide model latency.
- Demo mode replays recordings from `public/demo` through the same event path and never touches the network.

- **Online demo** (`src/place.ts`, `--mode pages`, `.github/workflows/pages.yml`): static files under `/V.O.I.D/`, published on every push to `main`. `ONLINE` switches off everything that needs the server. Files from `public` always go through `local` or `recorded`, never a path that starts with `/`.

### How the interface adapts

Deterministic decisions, with no LLM-generated UI and no per-category templates. `compose` in `src/intel/compose.ts` runs them all in under a millisecond and returns a reason for everything it shows, leaves out, or finds impossible:

1. **The shape of a value picks its component**, through the registry in `src/ui/shapes.tsx`.
2. **Facts are composed** (`src/intel/derive.ts`): dates become a timeline, small measures a row of numbers, people a network. The result is a fact with a shape of its own, and takes the place of its parts only when it makes the page.
3. **Every fact finds its widget** (`src/intel/widgets.ts`). The first row whose `detect` accepts it gets it, so special ones stand before general ones.
4. **A formula sets prominence** (`src/intel/score.ts`): a weighted sum of six signals, times a gate on relevance, minus penalties.
5. **The page is for a glance** (`src/intel/reading.ts`, `DEPTHS`): at most six things to read, three of them short texts of about 12 words, plus one film or recording. Quick facts come first and the texts last. The rest is left out, not listed. A timeline is a scene or nothing.
6. **Safety is placed, not scored**: a serious risk comes first, a moderate one and allergens are one line under the name (`Plan.cautions`, `src/ui/Caution.tsx`), a low one is not shown. No formula and no archetype can change that, and tests try.
7. **The strongest spatial fact the archetype cares about picks the scene**: parts give Anatomy, a map or a position gives Territory, three dated events give Timeline, comparable peers give Shelf, the object's colours give Studio, playable songs give Listen, otherwise plain.
8. **The segmentation outline sets the layout** (`src/ui/layout.ts`): blocks sit a fixed distance from the silhouette, and what does not fit is left out. A film gives way before words do.

### Modes

`shared/modes.ts` holds the five modes (Explorer, Creator, Specialist, Trader, Guide). A mode is a row of topic weights, never a separate page.

- They are interchangeable: one model answer covers all five, with the current mode asked for first. Switching must stay instant and make no request.
- A mode ranks facts, it does not own them. Topics it barely weighs are left out because another mode shows them; tests check that no topic is homeless and that no two modes share more than half of what they show.
- `ask` in `shared/topics.ts` is what the model is asked for, with a length. Only topics a mode weighs at `ASKED` (0.7) or more are asked for. A topic without `ask` comes from a database or the picture.
- `tells` marks topics that are read as a sentence however short they are. Everything else up to 8 words counts as a quick fact.
- Following or typing a name also makes one text-only model call, so every mode has something to show.

### Archetypes and the sandbox

- An archetype (`src/intel/archetypes.ts`) is a set of preferences: meanings, kinds of knowledge, widgets, depth, evidence. The five modes are archetypes that come with the app and cannot be edited. A copy keeps the fine weights per topic through `base`.
- The server only knows modes. `nearestMode` picks one, and it only decides what the model is asked first.
- The sandbox is for research, not part of the MVP. Only `--mode sandbox` builds it in. Its samples in `public/sandbox` also feed the demo, so they stay.
- `/sandbox` (`src/sandbox/`) is a separate chunk that draws the real `Knowledge` on frozen datasets, so what works there works in the app.
- Storage is strictly apart: the app reads `void.setup`, the sandbox writes `void.sandbox`. `production.promote` in `src/intel/setup.ts` is the only door, and only the dialog calls it.
- Everything read from a file or from storage goes through `readArchetype`, `readFormula`, `readSetup` or `readDataset`.

### Extending

- **Widget**: add a row to `WIDGETS`. For a new form, add a shape to `Value` and a component to `REGISTRY`; the types show every place that is missing. To combine facts, add a function to `compositions`.
- **Meaning**: add a row to `SEMANTICS` and use it in `TOPICS`. The archetype editor picks it up.
- **Topic**: a row in `TOPICS` with a length in its `ask`, `tells` when it is a sentence, and a weight of at least 0.45 in one mode, or the tests call it homeless.
- **Linked source**: a row in `LINKED` with the Wikidata property that holds its number.

- **Source**: add a kind to `Feed`. If it moves, give it a video element and `moves`, and following works.
- **Mode**: add a row to `MODES`. The prompt, the bar and the tests pick it up.
- **Category**: extend `CategoryId` in `shared/types.ts` and add a row to `CATEGORIES` in `shared/topics.ts`. The Gemini schema picks it up from there. No interface code should change.
- **Data source**: add a module in `server/providers/` and an entry in `PROVIDERS` in `server/retrieve.ts`. Fetch with `getJson` from `server/net.ts`, which caches on disk and treats error bodies sent with status 200 as failures.
- **AI model**: implement `VisionService` in `server/vision/` and add it to `SERVICES` in `index.ts`.
- **Eye tracker**: implement `GazeSource` in `src/attention/gaze.ts`. The world, facts, parts, alternatives and map all listen to the same source.

## Rules to keep

- Unsourced model facts are marked "est.", explained once at the bottom and nowhere else; sourced facts link to their source and replace estimates on the same topic. Old prices show their date.
- Status colours are only for safety and conservation, always with a word beside them. `--stop` is only for ending something that plays.
- Progress shows real events only. Nothing moves while the viewer is reading it.
- Made for browsing by eye. Whatever is looked at ends when the gaze leaves it. Sound does not: it is heard, so it plays on until it is looked at again, shown by the same bar in `--stop` red. Nothing may sound without its control being on the page. Clicking is only for modes, going back, settings, typing, and playing or pausing a film.
- No buttons that lead to other sites. Only source credits are links.
- The detector's class is never shown. It is a hint for telling things apart, not a name.
- An imported file never leaves the computer. Only cut-outs do, and the hint says to whom.
- Quick before long. Somebody who wants a deep dive takes out their phone, so never go past three short texts or bring back a list of leftovers. With only one text the user found the page too empty.
- A wrong name is worse than none. Never fill a page from a guess.
- Before adding anything to a mode, ask what that viewer would want V.O.I.D to do next. Room is scarce, so it has to earn its place.
- Creator has to give something to use: songs, credits, steps, colours. A description alone belongs in another mode.
- Do not use Gemini search grounding: it is not free on Gemini 3 and newer.

## Traps

- A block without room stays in the page, `inert`, to be measured. Anything that plays or is looked up by `data-fact` has to skip it.
- iNaturalist's recordings can be played but not read (no CORS), so the waveform in `Sounds.tsx` is a sign and not a measurement.
- `import.meta.env.MODE` has to stand in `main.tsx` itself. Through an imported constant the bundler still ships the sandbox chunk.
- A gate of 0 is a plain weighted sum. On the demo pictures, two modes then shared 17% of their page on average and 43% at worst, against 10% and 33% at 0.8. Check `keeps the archetypes apart` before changing the default.
- A control inside something with `data-fact` must not be `data-ui`: that counts as looking away, and closes the panel it stands in.
- A button that replaces itself is gone from the page before the click reaches `window`. `mouseGaze` ignores such clicks, otherwise they count as a click beside the object and close the look.
- Commons offers films as QuickTime too, which Chrome does not play. Only WebM and MP4 are used.
- Wikimedia answers with 429 for minutes after a burst. Record samples one at a time, with pauses.

- MediaPipe needs its classic build on the page and its module build in a worker. The module hands itself over only once, so each model loads it with another query (`filesFor` in `worker.ts`).
- The int8 version of the detector finds nothing on the GPU. Use float16.
- A checked-out film that has ended looks like a still picture, so checks have to call `play()` after a jump.
- Nothing may decode or compile while a film plays. Jumping in the second copy took 124 ms in `crossing.mp4`, which has one keyframe in its first 8 s, and starting the models froze every film for a second. Only a film without sound shows it as `waiting`; with sound, frames are skipped. Test from a freshly started browser, because a warm one hides it.
- While a film is paused no frames arrive, so nothing can be followed. `frozen` in `World.tsx` makes it a photo.
- `@mediapipe/tasks-vision` must stay on 0.10.x with `public/magic_touch.tflite`. Version 1.5.0 with its new model hung on CPU and failed on GPU on the development laptop. Test on real hardware before upgrading.
- If every unit test fails with `Cannot read properties of undefined (reading 'config')`, the terminal is in `c:\` instead of `C:\`. `cd` to the folder with a capital `C:` and run again.
- Gemini refuses the answer schema with "too many states" when the long `facts` list also has `maxItems`. The mock accepts anything, so try schema changes against the real API.
- Scene names are class names on `.knowledge`, so never reuse one for an element inside it. That is why the timeline's own element is called `years`.
- `public/mediapipe/` is generated from `node_modules` by a Vite plugin and is only copied when missing. Delete it after changing the MediaPipe version.
- `src/ui/Knowledge.tsx` measures blocks and feeds the sizes back into the layout. A floating detail panel (class `over`) must not count towards its block's height, or opening a fact causes an endless render loop.
- UPCitemdb documents 100 lookups a day, but its search answered with a limit of 20 on 30 December 2026. Openverse allows only 10 searches a day without an account, so it comes last. `.cache` keeps responses for a week; delete it to see fresh data.
- MusicBrainz allows one request a second (`gap` in `getJson`) and is often slow or unreachable. Nothing may depend on it.
- Deezer's extracts expire after about 15 minutes, so its albums are cached for 8. Apple's do not expire.
- Commons search reports "too busy" inside a 200. `viewsOf` searches only when the article has fewer than three usable pictures.
- Reading the musical key from an extract was wrong more often than right. Only tempo is measured.
- `DOUBTFUL` in `src/vision/outline.ts` was set from 90 looks at the demo pictures. Measure again before changing it.
- Reading anger from MediaPipe's face shapes was tried and is too weak: a clearly angry face scored 0.3 for lowered brows, and a calm portrait 0.12.
- `paletteGap` cannot tell whether two pictures show the same thing. A moka pot and a fox came as close as 0.05.
- Several Gemini requests at once run into the free tier's limits and time out. Compare prompts two at a time at most.
- Asking a model to "prove this name wrong" made it swap right names for wrong ones, and reference photos biased it towards the names that had one. Keep the second look a neutral contest.
- When testing recognition with screenshots, mask the interface text first. The model reads it and agrees with it.
- The Claude adapter is tested against a mock only, and eye control only with a moving portrait, not a person.

Design reasoning is in `docs/DYNAMIC-UI.md`. Technology comparisons, licences and changes from the original brief are in `docs/ARCHITECTURE.md`.
