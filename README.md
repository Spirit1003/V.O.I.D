# V.O.I.D

**Visual Object Identification & Discovery.** Look at something and keep looking. V.O.I.D lifts it out of the picture, works out what it is, and sets what is worth knowing around its outline.

![A red fox cut out of its photo, standing on a map of where it lives, with facts arranged around it](docs/images/fox.jpg)

It is a prototype for augmented reality that runs in a browser today. The mouse stands in for your gaze, or you can steer with your eyes through a webcam.

## Try it

**[Open the online demo](https://spirit1003.github.io/V.O.I.D/)** in Chrome or Edge on a computer. It has eleven pictures and all five modes, and nothing to install. Recognising your own things needs the full version below.

### Run the full version

You need [Node.js](https://nodejs.org) 22.18 or newer, and Chrome or Edge.

```
git clone https://github.com/Spirit1003/V.O.I.D.git
cd V.O.I.D
npm install
npm run dev
```

Open http://localhost:5173, choose **Try the demo**, and rest the pointer on the object. The demo needs no key and no camera.

#### Recognise your own things

1. Create a free [Gemini key](https://aistudio.google.com/apikey), or use a paid [Claude key](https://platform.claude.com)
2. Copy `.env.example` to `.env` and fill in `GEMINI_API_KEY` or `ANTHROPIC_API_KEY`
3. Restart `npm run dev`, then choose **Use my camera** or **Open photos or a film**

Without a key, V.O.I.D still cuts objects out, and you type the name yourself.

## What it does

- **Looking is the gesture.** Rest on an object to select it, on a fact to open it, on an alternative to make it the new subject.
- **The object is the page.** There are no templates. Ordinary code scores the facts and arranges them around the object's real outline.
- **Facts have sources.** They come from Wikipedia, Wikidata, GBIF, iNaturalist, Open Food Facts, PubChem, MusicBrainz and others. What only the AI said is marked "est."
- **It does not guess.** Doubtful names get a second look. When the picture is not clear enough, it says so.
- **It follows things that move**, in a camera picture or a film, even when they pass behind something.

### Five ways to see the same thing

Explorer, Creator, Specialist, Trader and Guide each care about different facts. Switching is instant and makes no new request.

| Explorer | Creator |
|---|---|
| ![A moka pot with its maker, its year, alternatives and a film](docs/images/moka-explorer.jpg) | ![The same pot with its colours, materials and steps to draw it](docs/images/moka-creator.jpg) |

## How it works

```mermaid
flowchart LR
  A[Gaze rests on something] --> B[Cut it out, in the browser]
  B --> C[AI model names it]
  C --> D[Open databases, all at once]
  C --> E[Score, choose, arrange]
  D --> E
  E --> F[Facts around the outline]
```

It is written in TypeScript and React. [MediaPipe](https://developers.google.com/edge/mediapipe) does the cutting out, the object detection and the eye tracking on your own computer. A small Node server without a framework keeps the key and talks to the AI and the databases.

## Privacy

- Photos, films and the eye tracking video stay on your computer.
- The AI service gets a crop of what you picked, the current mode, and names you type or follow. For something that moves, it gets up to two more crops.
- The databases get the name of the object.
- On Gemini's free tier, Google may use what you send to improve its products.
- Films, sounds and some pictures, also in the online demo, are loaded straight from Wikimedia, iNaturalist, Apple, Deezer and similar services, which see your IP address as any website does.
- Your key stays on the local server. The server has no login, so keep `HOST` on `127.0.0.1`.

## Known limits

This is an experiment. Do not rely on it for safety, health or money.

- Recognition has been tried on only a few real objects, and the Claude adapter only against a mock.
- Following was tested with films, not with a live camera. Eye control was tested with a moving portrait, not with people.
- Product facts are strongest for food. Prices can be years old, so their date is shown.
- Transparent or partly hidden objects can get ragged edges.
- Selecting an object needs a pointer or eye control. There is no keyboard way yet.
- The names and "est." facts in the demo are written by hand. Its sourced facts are real recordings.

## Documentation

| | |
|---|---|
| [Using V.O.I.D](docs/USING.md) | Every gesture and key, your own files, settings, the sandbox |
| [How it works](docs/HOW-IT-WORKS.md) | The whole system explained from the start. Begin here to read the code |
| [The dynamic interface](docs/DYNAMIC-UI.md) | How each page is composed, scored and laid out |
| [Architecture](docs/ARCHITECTURE.md) | Technology comparisons, measurements and data sources |
| [Credits](CREDITS.md) | Authors and licences of all pictures, models and data |

## Development

| | |
|---|---|
| `npm run dev` | App and API on one port |
| `npm run build`, `npm start` | Build, then serve the build |
| `npm run typecheck`, `npm test` | Types and unit tests |
| `npm run e2e` | Checks in installed Chrome, with a fake camera and a mock AI. Some need a connection |
| `npm run sandbox` | The app with the research sandbox at `/sandbox` |
| `npm run build-pages` | Build the online demo. GitHub publishes it by itself after each push to `main` |
| `npm run bench` | Measure what following things costs on your computer |
| `npm run record-demo`, `npm run record-samples` | Rebuild the recorded data from live sources |

[CLAUDE.md](CLAUDE.md) holds the working notes for AI coding agents. Its rules and traps are useful to people too.

## Licence and credits

The code is under the [MIT licence](LICENSE). Pictures, test films, models and recorded data are not: each keeps its own licence, listed in [CREDITS.md](CREDITS.md).

The red fox and moka pot photos are in the public domain, the second by Alexandre Albore.
