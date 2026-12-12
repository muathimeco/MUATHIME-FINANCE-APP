# Daythime

Daythime is a responsive personal workspace for everyday tasks, notes, memories, events, files and AI assistance.

## Cloudflare Pages

- Production branch: `daythime-app`
- Pages project root directory: `daythime`
- Build output directory: `.`
- Production URL: https://daythime.pages.dev

The static frontend is `index.html`. It calls the Daythime API Worker for account access and workspace data.

## Guided product tour

The first-visit introduction is a continuous, approximately 92-second animated product tour without narration. With the optional narration enabled, the timeline expands to approximately 99 seconds so the spoken explanation can finish naturally. It is designed to explain the app in plain language rather than show a sequence of slides.

- The Daythime D mark travels from its position into the centre, reveals the Daythime wordmark, then moves aside as the tour begins.
- Twelve chapters demonstrate account creation, sign-in, Home, Tasks, Notes, Memories, Events, Daythime AI, Files & camera, and responsive layouts.
- Product scenes show app-like interfaces inside phone, tablet and laptop mockups, including a final view of all three device sizes.
- The closing sequence reveals the Daythime wordmark, then returns the D mark to the sign-in screen.
- Users can skip the tour, replay it from the sign-in screen, and optionally enable sound. Sound is off by default.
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
