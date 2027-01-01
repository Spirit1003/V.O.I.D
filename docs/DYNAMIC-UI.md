# The dynamic interface

This is the design V.O.I.D is built around. Everything else in the project exists to feed it.

## The idea

**Attention is the only input, and the object is the page.**

You look at a thing and it is lifted out of the world. Its information settles against its real outline. You look at a fact and it opens. You look at an alternative and it becomes the new subject. One gesture does everything, at every level.

## What was considered

| Direction | Verdict |
|---|---|
| Card grid or bento dashboard | Rejected. The object shrinks to a thumbnail, and every object looks the same. |
| Radial menu or orbiting items | Rejected. Looks good empty, but text on a ring is hard to scan and long values break it. |
| Node-link graph | Rejected as the main view. It shows that things are related, not what matters. |
| HUD callouts everywhere | Rejected. Lines are only useful when a label belongs to a specific place on the object, so they survive in one scene only. |
| One template per category | Rejected. It cannot cover an open-ended world. |
| **Contour typesetting with a scene chosen by data** | **Chosen.** |

## How it adapts

Four independent decisions, all ordinary code, no model involved.

### 1. The shape of the data picks the component

A category never picks a component. A fact declares its shape and the registry renders it.

| Shape | Looks like | Example |
|---|---|---|
| `quantity` | Large numeral | 5 years |
| `range` | Numerals with a span | $36 to $90 |
| `level` | Named steps with one lit | Least concern to Extinct |
| `list` | Running text, sized by share when shares are known | Ingredients |
| `sequence` | Ordered chain | Family lineage |
| `size` | The object's own silhouette beside a person or a hand | 0.9 m long |
| `text` | A sentence | How it works |
| `media` | Photographs with credit | In the wild |
| `tracks` | Songs that play when looked at | A record |
| `timeline` | Years with what happened, or a scene | A building |
| `relations` | Lines to people and things, which can be followed | An album |
| `figures` | A few small numbers side by side | An animal |
| `molecule` | The structural formula, drawn from its atoms | A medicine |
| `bars` | Amounts on one scale, each judged against published limits | Food |
| `point` | A place on the map | A building |
| `recordings`, `video` | Sound and film that play when looked at | A wolf |
| `parts`, `places`, `peers` | A scene (see 3), or a compact form when another scene wins | |

A category the app has never seen still renders, because its facts still have shapes.

### 2. A score decides prominence

    S = (0.25 M + 0.20 O + 0.20 E + 0.15 I + 0.10 F + 0.10 P) x (0.2 + 0.8 M) - penalties

| | Signal | Comes from |
|---|---|---|
| M | Relevance to the archetype | Its weights, per topic or per meaning |
| O | Fit with the object | A row of numbers per category in `shared/topics.ts` |
| E | Evidence | How good the source is, and how surely the record belongs to the object |
| I | Interaction | How much there is to do with the widget |
| F | Freshness | A price loses half its weight every year. Nothing else ages |
| P | Personal preference | Widgets the archetype pulls up or pushes down |

The second bracket is the **gate**. Without it, a well-sourced fact nobody asked for beats the one the archetype is about. Measured on the demo pictures: with the plain sum two modes share 17% of their page on average and 43% at worst, with the gate at 0.8 it is 10% and 33%.

Penalties are taken off for screen space, repetition, cost, slow media, long texts and doubt.

**Safety is outside the formula.** A serious risk comes first. A moderate one, and any allergens, stand in one line under the name in every mode, and take no place from anything else. A low one is not worth a word. A slider cannot change this.

**A budget sets how much there is to read.** The score alone filled pages with sentences, because stories weigh more than numbers, and pushed the grade, the food and the lifespan of an animal into a list of leftovers. So a page is now:

- at most six things to read, up to three of them short texts of about 12 words
- the others taken in at a glance: a number, a grade, a size, a picture, up to three names, or 8 words at most
- one film or one recording on top, because it is not read
- nothing else. There is no list of leftovers: another mode shows other things, and a deep dive belongs on a phone

A quick fact leads and the texts come last. A scene with words of its own counts as one of the six. One text was tried first and left the page empty. Each fact can say why it is there.

### 3. The strongest spatial fact picks the scene

| Scene | Needs | What it does | Typical |
|---|---|---|---|
| **Anatomy** | 3 or more located parts | Labels attach to points on the object | Generic objects |
| **Territory** | A range map or a position | The object stands on a tilted map of where it lives, or exactly on its place. Look at the map and it tips up to be read | Animals, buildings |
| **Timeline** | 3 or more dated events | The object stands on a line of time with true distances, from its first year to today | Inventions, buildings |
| **Shelf** | 2 or more comparable peers | The object stands among alternatives, ordered by the measure that matters | Products |
| **Listen** | Songs with extracts | The record slides out of its sleeve and turns while a song plays | Records |
| **Plain** | Nothing | The object and its facts | Anything |
| **Studio** | The object's own colours | The object stands on a band of its colours | Creator |

A scene is only used when the current mode cares about it, so the same object changes shape with the mode.

### Composed facts

Some facts say more together. Dates found in databases and sentences become a timeline, three or more small measures become a row of numbers, and makers, credits and connections become a network. A composed fact is scored like any other, takes the place of its parts when it makes the page, and falls apart into them when it does not. Years are read from sentences by a pattern, not by a model, and one estimate makes the whole an estimate.

### Reasons

Every decision is kept with its reason: shown, left out because the page is full or the outline left no room, already part of something else, below the evidence asked for, or impossible because nothing is known. The sandbox shows them all.

### The five modes

| Mode | Question | Usual scene |
|---|---|---|
| Explorer | What have I found, and what is its story? | Territory for animals, otherwise plain |
| Creator | How was it made, and what can I make from it? | Studio, or Listen for music |
| Specialist | How exactly does it work? | Anatomy |
| Trader | Is it genuine, how rare is it, and what is it worth? | Shelf |
| Guide | How do I explain it to someone else? | Plain |

They are a product decision, not a scientific classification of people. Safety is not a mode: it is the same in all of them.

### 4. The outline sets the layout

The segmentation mask gives the left and right edge of the object at every height. Each block of text is pushed in until it sits a fixed distance from that edge. A tall bottle and a long fox produce different pages from the same code.

Blocks are measured, then placed in score order on whichever side has room. What does not fit is left out rather than overflowing, and a film gives way before words do.

## Behaviour that makes it feel alive

- **The outline is the progress bar.** While you dwell, the object's own contour draws itself. It shows what will be selected and how long is left.
- **Time stops when you stare.** The frame freezes when selection begins, so the outline always matches the picture.
- **The world falls away.** The background blurs and darkens. The object keeps its colour and is the only vivid thing on screen.
- **The object sets the palette.** The accent colour is sampled from the object's own pixels.
- **Facts arrive when they arrive.** The name streams in first, then each source as it answers. Nothing waits for the slowest one.
- **Nothing moves while you are reading it.** New arrivals wait until you look away.
- **Changing who you are rearranges everything**, instantly, with no request.

## Choosing what is meant

The object's own edge is the best frame, when there is one. Three things can go wrong: there is no clear edge, the wrong thing has it, or only a part is wanted.

1. **Look closer first.** A doubtful edge is tried again on the area around the gaze. That finds handles, leaves and paws, and costs about 60 ms.
2. **Then ask.** Both shapes are drawn, and nothing is sent until one is chosen. Looking elsewhere for a few seconds is a no.
3. **Or frame it yourself.** A circle or a square follows the gaze at the size you set. The model sees the frame and, dimmer, what it belongs to, so it can answer "front fender of a Porsche 911".

## The thing behind the thing

A picture search can show a record. It cannot play it, name its producer, or say how to recognise the first pressing. Where an object carries a work, the work matters more than the object. For everything else, Creator offers steps to make it and its colours.

## Looking is the only gesture

Reading a page must not need a hand. Two rules follow:

1. **Looking starts it.** What is watched ends when the gaze leaves it. What is heard plays on, because nobody listens with their eyes: look at it again and the same bar fills in red and stops it. Whatever moves or fills waits half a second first, because the gaze crosses a lot on its way. Interest shows in how long a look lasts, so a film grows after 1.6 seconds of playing, around the spot it is watched at.
2. **Nothing leads out of the experience.** A button to a video site ends the look it came from. What is worth watching is played in the page, and what cannot be is left out. Source lines stay links, because licences and trust need them.

Things to take along are offered late, not listed. After 2.4 seconds on the object or 1.3 on a colour, two buttons appear on it, chosen by looking and gone with the gaze. Clicking still works everywhere, and is needed only for modes, going back and typing.

## Honesty rules

- Another picture never passes for yours: it is labelled, credited, and yours stays one look away.
- Every service asked is named on screen, including the AI. One that failed comes first, with the reason.

- A sourced fact links to its source. A model estimate is marked with "est." and says so when opened.
- Sourced data replaces a model estimate on the same topic.
- Old prices show their date.
- Progress shows real events only. When duration is unknown, the outline circulates instead of filling.
- Status colours are reserved for safety and conservation, always with a word beside them.

## The sandbox

A research tool, built only with `--mode sandbox`. `/sandbox` draws the real page on frozen datasets: nine samples, whatever you froze from a look, or something fetched once by name. Move a slider and the page follows, with no request. Two archetypes can stand side by side.

It has its own storage. The app changes only through "Use in V.O.I.D", which lists every change first and keeps the setup it replaces.

## Adding a category

Add one entry to `CATEGORIES` in `shared/topics.ts`: a label and topic weights. No interface code changes. Add a provider in `server/providers/` if there is a good data source for it.
