# How V.O.I.D works

**V.O.I.D (Visual Object Identification & Discovery)** is a web app that tells you about whatever you look at. Keep your gaze on an object and the app freezes the picture, cuts the object out, works out what it is, and arranges facts around its outline.

It is a prototype for augmented reality. Today it runs in a browser with a webcam, and you point with the mouse or with your eyes.

This document explains how it works from start to finish. You should be able to follow it if you know some programming. You don't need any background in AI or computer vision.

## Contents

1. [Try it](#1-try-it)
2. [The big picture](#2-the-big-picture)
3. [One look, step by step](#3-one-look-step-by-step)
4. [Cutting out the object](#4-cutting-out-the-object)
5. [Naming the object](#5-naming-the-object)
6. [Finding the facts](#6-finding-the-facts)
7. [Building the screen](#7-building-the-screen)
8. [The five modes](#8-the-five-modes)
9. [Steering with your eyes](#9-steering-with-your-eyes)
10. [Dependencies](#10-dependencies)
11. [Code map](#11-code-map)
12. [Extending it](#12-extending-it)
13. [Testing](#13-testing)
14. [Privacy, cost and limits](#14-privacy-cost-and-limits)
15. [Glossary](#15-glossary)

## 1. Try it

You need [Node.js](https://nodejs.org) 22.18 or newer, and Chrome or Edge.

```
npm install
npm run dev
```

Open http://localhost:5173 and choose **Try the demo**. It needs no camera and no key. Rest the pointer on the object, then press **1** to **5** to switch modes.

To recognise real objects, copy `.env.example` to `.env`, add a [Gemini key](https://aistudio.google.com/apikey) (there is a free tier) or a Claude key (paid), restart, and choose **Use my camera**.

## 2. The big picture

The project has two halves that share one set of types:

- **The browser app** handles the camera, the gaze, the cut-out and the display.
- **A small server** keeps the AI key secret and talks to the AI and the databases.

```mermaid
flowchart LR
  subgraph Browser
    G[Mouse or eyes] --> D[Dwell detector]
    D --> S[Segmentation]
    S --> UI[Facts around the outline]
  end
  subgraph Server
    A[AI model: what is it?] --> L[Databases: what is known?]
  end
  S -- small picture --> A
  A -- name and estimates --> UI
  L -- sourced facts --> UI
```

Three ideas explain most of the design:

1. **Attention is the only input.** Looking at something for long enough selects it. There is no "scan" button. A film plays while you look at it. Sound starts when you look at it and plays on until you look at it again.
2. **The AI names things and databases back it up.** When both cover the same topic, the sourced fact replaces the AI's estimate.
3. **The interface is computed, not generated.** The AI supplies data. Ordinary code decides what appears, where, and how big.

## 3. One look, step by step

These are the default timings, counted from the moment your gaze settles.

| Time | What happens |
|---|---|
| 0.45 s | The app notices that you have stopped on something |
| 0.8 s | The frame freezes and the object is cut out. Its outline starts drawing itself as a progress bar |
| 1.5 s | The view leans in, and the picture is sent to the AI |
| 2.4 s | The look is confirmed. The object lifts off the background and facts appear as they arrive |

The request leaves at 1.5 s, **before** the look is confirmed, so part of the AI's delay is hidden behind the animation. If you look away before 2.4 s, everything is cancelled, including the request.

This logic, the *dwell detector*, tolerates small movements, because neither a hand nor an eye ever stays perfectly still.

A look is always in one of three phases, managed by the `Session` class:

```mermaid
stateDiagram-v2
  [*] --> look
  look --> hold: gaze rests on something
  hold --> look: gaze leaves
  hold --> known: gaze stays long enough
  known --> known: follow a related object
  known --> look: go back
```

## 4. Cutting out the object

**Segmentation** means deciding which pixels belong to the object. V.O.I.D uses MediaPipe's *Interactive Segmenter*, a 6 MB neural network that runs inside the browser. It takes a picture and a point, and returns a confidence between 0 and 1 for each pixel.

Classic algorithms then turn that into a usable shape:

1. **Shrink** the mask to a small grid, to save work.
2. **Flood fill** from the point you looked at, to keep a single connected object.
3. **Trace the contour** with `d3-contour`, which implements *marching squares*.
4. **Smooth** the outline to hide the pixel staircase.
5. **Measure a profile**: the object's left and right edges at 48 heights. The layout uses this later.

On the development laptop, segmentation takes about 30 to 45 ms on the graphics chip. If the model can't run, the app falls back to a plain rounded region.

Some things have no clear edge. The app measures how undecided the mask is. If it is too undecided, it tries again on a smaller area around your gaze, and if that fails too, it **asks** whether to use a circle instead.

You can also choose a circle or a square yourself, in Settings or with **F**, and scroll to resize it. That is the way to ask about one part of something bigger. The AI then gets the framed part at full brightness, and the rest around it slightly darkened, so it knows what the part belongs to.

### When it moves

Freezing the picture does not work for a bird: by the time you have looked for 0.8 s, it is somewhere else. So for a camera or a film, a second set of tools runs in a *worker*, a separate thread that cannot make the page stutter.

1. **Optical flow**, for nearly every frame. It compares small patches with the frame before and finds where they went. This takes a few milliseconds and works for anything with some texture.
2. **An object detector**, a few times a second. It says where things are, and it is asked more often when something is going wrong and less when nothing moves. Its names are never shown, because it knows only 80 and calls a fox a dog.
3. **A tracker** puts both together. Every thing gets a number and keeps it. When it is hidden, the tracker guesses where it should be, and takes it back only when its colours fit.

The look then belongs to the object. As long as your gaze stays with it, time counts, wherever it goes. While it is out of sight, time waits. Its outline is traced again about four times a second and moves along in between.

Meanwhile the app keeps the best frames: large, sharp and whole. The object is lifted out of the best one, and up to two others that show another side go to the AI as well.

### Your own photos and films

An imported file is just another source, like the camera. Everything after it is the same. A film is also studied on a second copy, so that a thing is known again elsewhere in it and can be shown from other sides. Frames are taken closer together where things move fast. This only happens while the film stands still, because jumping around in the copy takes the decoder away from the film you watch.

There is no timeline. You play, pause, or watch again, and turn the sound on or off when there is some. Everything on top of the picture leaves after about two seconds and comes back when the pointer nears the top or the bottom, or when the film stops. While you look at something the film waits by itself.

What was recognised is remembered for as long as the page is open: by place in a photo, by number in a camera picture, by its path through a film.

## 5. Naming the object

### The first answer

The browser sends a crop of at most 640 pixels, with the object at full brightness and its surroundings darkened. The darkening shows the AI which object is meant.

The AI has to answer in **JSON that follows a fixed schema**: name, category, confidence, lookalikes, parts, related objects and facts.

The answer is *streamed*, so it arrives piece by piece. A small parser reads the unfinished JSON, and because the name comes first, the database searches start while the AI is still writing.

### Saying "I don't know"

The AI first writes down what it can literally see, then whether that is clear enough for a name. If it is not, or if its confidence is low, the app shows "No clear object" and what it could make out. With a poor picture, nothing is shown until the second look agrees.

The AI is also told what it is used for. Without that, it answered "smartphone" for a phone showing a photo. Now it looks at what a screen, a poster or a sleeve shows.

### The second look

An AI can be confident and wrong. So the app checks again when:

- the picture is small or blurry,
- the confidence is low, or
- the answer is an animal species, since many have lookalikes.

The second look is a **contest**. The AI lists the features it can see, then scores several names against them, without being told which name came first. Plain code then decides:

| Result of the contest | What the app does |
|---|---|
| The first name wins clearly | Keeps it |
| Another name wins clearly | Replaces it, along with every fact about the wrong object |
| Nothing wins clearly | Says "Probably", or names a broader group such as "Theropod dinosaur" |

With a poor picture, the app never claims to be sure of an exact name after this check.

**Lesson learned:** the first version asked the AI to "prove this name wrong". It obeyed too eagerly and replaced likely right answers with wrong ones. A neutral contest worked much better.

### Changing the AI

The prompt, the schema and the contest know nothing about a particular AI. Each service is a small adapter with the same interface. Gemini and Claude are included, and one line in `.env` switches between them.

## 6. Finding the facts

Once the object has a name, the server asks every relevant source **at the same time**. If one is slow or down, the others carry on.

| Source | Provides | Used for |
|---|---|---|
| Wikipedia | Summary, pictures | Most objects |
| Wikidata | Maker, date, materials, size, lifespan | Most objects |
| GBIF | Map of sightings, conservation status | Animals |
| iNaturalist | Family tree, photos | Animals |
| Open Food Facts | Ingredients, Nutri-Score, alternatives | Food |
| UPCitemdb | Prices | Products |
| Wikimedia Commons | Other pictures of the same thing | Most objects |
| Apple Music, Deezer | Songs with a 30 second extract, the sleeve | Records |
| MusicBrainz | Editions, credits, samples | Records |
| Wikimedia Commons, Openverse | Pictures of related objects | When Wikipedia has none |

The bottom left corner names every service that was asked, including the AI. If one fails, it comes first, with the reason. Rest your gaze there for the details.

None of them needs a key. Answers are saved on disk for a week, which is faster and respects their limits.

Every piece of information has the same shape, called a **Fact**. Simplified:

```ts
interface Fact {
  topic: string        // "history", "price", "materials"...
  label: string        // the title on screen
  value: Value         // a quantity, a list, a map, a text...
  source?: Source      // missing means the AI estimated it
  confidence: number
}
```

On screen, a fact without a source is marked **est.** for "estimated". A sourced fact names its source when you open it.

The server sends results as *NDJSON*, one JSON object per line, so the browser can show each one immediately.

## 7. Building the screen

There is no "animal page" or "product page". Four rules build every screen, and each choice is kept with its reason:

1. **The type of value picks the component.** A quantity becomes a big number, a list becomes running text, and a risk becomes a scale.
2. **A score decides importance.** A page has at most six things to read: quick ones, such as a number or a grade, and up to three short texts. One film or recording can join them. The rest is left out.

   ```
   score = (relevance, fit, evidence, interaction, freshness and preference, weighted and added)
           × a gate that holds back what this viewer does not care about
           − penalties for size, repetition, cost and doubt
   ```

3. **The data and the mode pick the scene.**

   | Scene | Needs | Shows |
   |---|---|---|
   | Territory | a map or a position | The object standing on the map of where it lives or stands |
   | Timeline | three dated events | The object standing on a line of time |
   | Studio | colours | The object standing on its own colours |
   | Anatomy | located parts | Labels attached to the object |
   | Shelf | related objects | The object among its alternatives |
   | Listen | songs | The record beside its songs, which play when you look at them |
   | Plain | nothing | The object and its facts |

4. **The outline sets the layout.** Text sits at a fixed distance from the object's real edge, using the profile from section 4. A tall bottle and a long fox give different pages from the same code.

Nothing moves while you are reading: new facts wait until you look away.

## 8. The five modes

The same object interests people for different reasons. A mode changes the point of view.

| Mode | Question it answers |
|---|---|
| **Explorer** | What have I found, and what is its story? |
| **Creator** | How was it made, and what can I make from it? |
| **Specialist** | How exactly does it work? |
| **Trader** | Is it genuine, how rare is it, and what is it worth? |
| **Guide** | How do I explain it to someone else? |

A mode is only a row of weights, for example `surprise: 0.95`. One AI answer covers all five, so switching just recomputes the scores: it is instant and sends no request.

**Safety is not a mode.** Serious dangers come first in all five, whatever any setting says. A moderate one is a single line under the name.

### Your own archetypes

A mode is one kind of *archetype*: a set of preferences. In the **sandbox** (a research tool, started with `npm run sandbox` and opened at `/sandbox`) you can copy a mode, blend two, or start from nothing, and set how much each kind of information matters. A live preview shows the result on sample objects, next to the reason for every choice. Nothing you do there reaches the app until you press **Use in V.O.I.D**.

The modes are a product decision inspired by research on how people look for information. They are not a scientific classification of people.

## 9. Steering with your eyes

Eye control uses an ordinary webcam. It is experimental.

1. **Find the face.** MediaPipe's *Face Landmarker* locates 478 points, including the irises.
2. **Measure.** The app computes 13 numbers, such as the position of the irises between the eye corners and the direction of the head.
3. **Calibrate.** You look at 13 dots, and *ridge regression* learns how those numbers relate to positions on your screen.
4. **Steady.** A *One Euro filter* smooths the trembling while your gaze rests and stays quick when it jumps.
5. **Snap.** The gaze is pulled to the nearest fact or button, because webcam tracking is imprecise.

Keep looking at a button to press it. Close both eyes for about a second to go back.

Mouse and eyes implement the same `GazeSource` interface, so the rest of the app doesn't know which one is in use. AR glasses could be added the same way.

## 10. Dependencies

### Runtime

| Package | Version | Licence | Why it is needed |
|---|---|---|---|
| `react`, `react-dom` | 19.3.1 | MIT | Builds the interface |
| `@mediapipe/tasks-vision` | 0.10.35 | Apache-2.0 | Runs the segmentation and face models in the browser |
| `d3-contour` | 4.0.3 | ISC | Turns the mask into an outline |
| `@anthropic-ai/sdk` | 1.25.0 | Apache-2.0 | Talks to Claude. Only used if you choose Claude |
| `@fontsource-variable/mona-sans` | 6.0.1 | OFL-1.1 | The typeface, served locally |

Gemini needs no package: the server calls it with the standard `fetch`. The server also uses no framework such as Express, only what Node.js provides.

### Development

| Package | Version | Licence | Why it is needed |
|---|---|---|---|
| `typescript` | 7.1.2 | Apache-2.0 | Checks types |
| `vite` | 8.4.6 | MIT | Development server and build |
| `@vitejs/plugin-react` | 6.4.0 | MIT | React support in Vite |
| `vitest` | 5.1.2 | MIT | Unit tests |
| `playwright-core` | 1.66.1 | Apache-2.0 | Drives a real browser in tests |
| `@types/*` | various | MIT | Type definitions |

### AI models

| Model | Runs | Size | Purpose |
|---|---|---|---|
| `magic_touch.tflite` | In the browser | 6.2 MB | Cuts out the object |
| `efficientdet_lite0.tflite` | In the browser | 7.3 MB | Finds objects in moving pictures. Loaded with the first camera or film |
| `face_landmarker.task` | In the browser | 3.8 MB | Finds the face and irises |
| Gemini or Claude | Online | | Names the object and writes estimates |

Keep MediaPipe on version 0.10. On the development laptop, version 1.5.0 with its new model was unusable.

## 11. Code map

| Folder | Contents |
|---|---|
| `shared/` | The types, topics and modes used by both halves. **Start here** |
| `src/session.ts` | The state of one look |
| `src/world/` | Camera, demo pictures, screen coordinates |
| `src/attention/` | Mouse, dwell detector, and eye tracking in `eyes/` |
| `src/vision/` | Segmentation, outline, colours, blur detection. Following things is in `tracking/` |
| `src/media/` | Opening files, studying films |
| `src/intel/` | Calls to the server, widgets, scores, choice of scene, archetypes |
| `src/sandbox/` | The place to try out archetypes and formulas. Left out of the normal build |
| `src/ui/` | Components, layout, scenes |
| `server/handler.ts` | The whole API |
| `server/vision/` | Prompt, schema, AI adapters, second look |
| `server/providers/` | One file per family of databases |
| `tests/`, `e2e/` | Unit tests and browser tests |

A good reading order is `shared/types.ts`, `src/session.ts`, `server/handler.ts`, `src/intel/compose.ts`, and finally `src/ui/layout.ts`.

## 12. Extending it

| To add | Do this |
|---|---|
| A mode | Add a row to `MODES` in `shared/modes.ts` and its name to `ModeId` |
| A category | Add its name to `CategoryId` in `shared/types.ts` and a row in `shared/topics.ts` |
| A database | Add a file in `server/providers/` and an entry in `server/retrieve.ts` |
| An AI service | Implement `VisionService` in `server/vision/` and list it in `index.ts` |
| A pointing device | Implement `GazeSource` from `src/attention/gaze.ts` |

## 13. Testing

```
npm run typecheck   # types
npm test            # unit tests, a few seconds
npm run e2e         # checks in a real browser
npm run bench       # what following costs on this computer
```

The browser tests use a fake camera and a fake AI, so they never spend a real key. Some query the live databases and need a connection.

Following is tested on painted films in which every position is known, and in the browser on a film made with a formula, so the drawn outline can be compared with the truth.

To test eye control without a person, a portrait moves in front of the real face model during calibration. This proves that the whole chain works, but **not** how precise it is with real eyes.

## 14. Privacy, cost and limits

**What leaves your computer**

- The cropped object and the current mode go, for something that moves with up to two more cut-outs of it, to the AI service you chose. On Gemini's free tier, Google may use them to improve its products.
- The name of the object goes to the databases.
- Photos and films you open are read by the browser alone. No file is ever uploaded.
- The video used for eye tracking is processed locally and is never sent.
- Your AI key stays on the local server and never reaches the browser.

**What it costs**

A look normally takes one AI request. A doubtful name adds one or two, and following a related object adds one. The databases are free but limited: UPCitemdb and Openverse allow only a few searches a day. Rest on the list of services to see what a look cost: the calls, the tokens, and the time to the name and to the last fact.

**Known limits**

- Many facts are AI estimates and can be wrong. Check anything important, especially about safety, health or money.
- Recognition has been tried on only a few real objects so far.
- Eye control has not been measured with real people yet.
- The Claude adapter has only been tested against a fake server.
- A blurry photo can still give a wrong name, even after the second look.
- Prices can be several years old. Their date is shown.
- Following has been tested with films, not with a live camera and a person.
- In the demo, the names and "est." facts were written by hand. The sourced facts are real recordings.

## 15. Glossary

| Term | Meaning |
|---|---|
| **Adapter** | A small piece of code that gives different services the same interface |
| **Dwell** | Keeping your gaze on one spot |
| **Flood fill** | Spreading from one pixel to its similar neighbours, like a paint bucket |
| **Mask** | An image that says how likely each pixel is to belong to the object |
| **NDJSON** | A format with one JSON object per line, easy to stream |
| **Ridge regression** | Linear regression that avoids extreme weights, which helps with little data |
| **Schema** | A description of the fields an answer must contain |
| **Segmentation** | Separating an object from its background |
| **Streaming** | Using an answer while it is still arriving |

## Credits

V.O.I.D builds on open work by the MediaPipe, React, Vite and D3 teams, and on data from Wikipedia, Wikidata, GBIF, iNaturalist, Open Food Facts, UPCitemdb, PubChem, Wikimedia Commons and Openverse. Picture credits are in [CREDITS.md](../CREDITS.md).

To go deeper, read [how the interface adapts](DYNAMIC-UI.md) and [the technology choices](ARCHITECTURE.md).
