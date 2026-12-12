# Daythime

Daythime is a responsive personal workspace for everyday tasks, notes, memories, events, files and AI assistance.

## Cloudflare Pages

- Production branch: `daythime-app`
- Pages project root directory: `daythime`
- Build output directory: `.`
- Production URL: https://daythime.pages.dev

The static frontend is `index.html`. It calls the Daythime API Worker for account access and workspace data.

## Guided product tour

The first-visit introduction is a 118-second animated product tour. It is designed as a continuous cinematic walkthrough rather than a static slide deck.

- Twelve chapters demonstrate account creation, sign-in, Home, Tasks, Notes, Memories, Events, Daythime AI, Files & camera, and responsive layouts.
- Product scenes show app-like interfaces inside phone, tablet and laptop mockups, including a final view of all three device sizes.
- The D mark and Daythime wordmark animate into the opening and closing sequences; the closing animation welcomes the signed-in user by name.
- Users can pause, skip, scrub, jump backward or forward, and replay the tour from the sign-in screen.
- Sound is off until the visitor interacts with the tour or enables the sound control. The sound control switches the score, sound effects and narration together.
- The original Web Audio score changes mood by chapter: cinematic opening/ending, hopeful onboarding, focused task scenes, warm notes/memories, and a brighter technology tone for AI.
- Layered interface and cinematic effects include soft clicks, pops, sweeps, whooshes, paper texture, camera-style accents, transitions and reveal cues. Effects are deliberately kept below the narrator.
- Narration uses the visitor's available English browser speech voice. Voice quality and available voices depend on the browser and operating system; it is not a human recording or a fixed studio voice track.
- Reduced-motion preferences are respected.

## Current feature boundaries

- Account creation and sign-in currently use email and password.
- Tasks, notes, memories and events are saved through the API.
- Daythime AI sends prompts to the assistant API.
- The file picker can select a local photo or document. Cloud file storage is not active.
- Gmail and Calendar connections are not active yet.

The tour describes the current interface and does not present planned integrations as working features.

## Voice narration

The guided tour includes a pre-generated English AI narration using Deepgram Aura-2 through Cloudflare Workers AI. The MP3 is served as a static Pages asset, so visitors do not trigger a new model request or incur a per-replay generation cost. Voice is optional and starts only when the visitor taps the Voice button. The animation timeline expands to match the narration length. The voice is AI-generated, not a human recording.

The narrated tour ends with a short “You’re ready to go” sign-off using the browser's available English speech voice, then plays the slower closing logo animation. Voice availability and voice quality depend on the visitor's browser and operating system.
