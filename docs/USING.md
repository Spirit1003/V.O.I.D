# Using V.O.I.D

Everything about an object works by looking. Rest the pointer on something, or your eyes with eye control. Only the small source lines are links to other sites.

## Gestures and keys

### Looking at objects

| Do this | To |
|---|---|
| Rest the pointer on something | Select it. Its outline draws itself as you look |
| Move away, press Esc, or left-click | Cancel |
| Keep looking at something that moves | Follow it. The look waits when it goes behind something |
| Look at the same thing again | See it at once. **Ask again** asks anew |
| Press **F** | Switch between the thing's own edge, a circle and a square. Scroll to resize the frame |
| **Not this?** | Correct the name |

### Reading the page

| Do this | To |
|---|---|
| Rest on a fact, a part, or the map | Open it |
| Pick a mode, or press **1** to **5** | See the same thing as an Explorer, Creator, Specialist, Trader or Guide |
| Keep looking at an alternative | Make it the new subject. Esc goes back |
| Keep looking at a picture at the top | See another one of the same thing in place of yours |
| Keep looking at a song, a recording or **Say it aloud** | Play it. It goes on when you look away. Look at it again to stop it |
| Keep looking at a film | Watch it for as long as you look. It grows when you stay with it |
| Keep looking at the object, or at one of its colours | Be offered to copy or save it. Look at the button to do so |
| Rest on the services, bottom left | See what each one was asked, how long it took, and why it failed |

### Your own photos and films

| Do this | To |
|---|---|
| Scroll | Go closer. Drag to move the picture, press **0** to see all of it |
| Click a film, or press the space bar | Pause it, go on, or watch it again once it is over |
| Press **M** | Turn the sound on or off |
| Move to the top or bottom of a playing film | Bring back the controls, which leave while you watch |

## Opening files

Choose **Open photos or a film**, or drop files anywhere on the page. JPEG, PNG, WebP, GIF, AVIF, MP4, MOV and WebM work when the browser can play them. A photo can have up to 120 million pixels, a film can last up to an hour. When a file cannot be opened, V.O.I.D says why.

The file never leaves your computer. Only the part you pick is sent to the AI. Nothing is kept after the page closes.

## When it is not sure

- A doubtful name gets a second look. If it does not hold, the name is replaced and the first guess is shown.
- With a poor picture, V.O.I.D says "Probably" or names the broader group.
- When it cannot tell what something is, it says what it can see instead of guessing.
- When the edge of something is not clear, it looks closer, and then asks before using a circle instead.
- "est." marks something the AI said that no source confirmed.

If a person or an animal looks angry, every mode says so first. This is an AI's reading of what is visible, and it can be wrong.

## Settings

- **Look with**: the mouse or your eyes
- **Pick things out by**: the thing's own edge, a circle or a square
- **How long to look**: 1.4, 2.4 or 5 seconds
- **Mirror** the camera picture
- **Follow moving things**: how much work goes into it, shown with a camera or a film

### Eye control

Choose **Settings → Look with → Eyes** and follow the 20 second calibration. Look at a button to press it, and close both eyes for a second to go back. Nothing from the webcam picture leaves your computer.

It is experimental, and much less precise than a mouse. Files cannot be opened with the eyes alone, because browsers want a click or a key for that.

## The demo

It has eleven pictures and needs no key and no camera. It also works offline, except for the Kind of Blue sleeve, the songs, sounds and films, and some of the smaller pictures.

### The online demo

The [online demo](https://spirit1003.github.io/V.O.I.D/) has no server behind it. It replays the same eleven pictures, and cuts things out of your own camera picture, photos and films. It cannot name them, look up a name, or follow an alternative. Nothing you show it is uploaded.

## The sandbox

The sandbox is for research and is not part of the normal build. Run `npm run sandbox` instead of `npm run dev`, then open `/sandbox`. Pick a sample object and look at it as anybody:

- **Archetype**: copy a mode, blend two or start from nothing, then set what matters
- **Formula**: change the weights, the gate and the penalties, for all widgets or for one
- **Saved**: keep experiments, move them between computers as files, or freeze something new by name
- **Why**, on the right: the reason for everything shown, left out or impossible

Nothing reaches the app until you press **Use in V.O.I.D**, and the setup it replaces can be brought back.
