# Daythime

Daythime is a responsive personal workspace for everyday tasks, notes, memories, events, files and AI assistance.

## Cloudflare Pages

- Production branch: `daythime-app`
- Pages project root directory: `daythime`
- Build output directory: `.`
- Production URL: https://daythime.pages.dev

The static frontend is `index.html`. It calls the Daythime API Worker for account access and workspace data.

## Guided product tour

The first-visit introduction is a 118-second animated product tour.

- Twelve chapters demonstrate account creation, sign-in, Home, Tasks, Notes, Memories, Events, Daythime AI, Files & camera, and responsive layouts.
- Product scenes show app-like interfaces inside phone, tablet and laptop mockups.
- The D mark and Daythime wordmark animate into the opening and closing sequences; the closing animation welcomes the signed-in user by name.
- Visitors can pause, skip, scrub, jump forward and replay. The rewind control has been removed.
- Sound is required to begin the guided tour. The sound gate unlocks narration, music and sound effects from a user gesture.
- The original Web Audio score changes mood by chapter: cinematic opening/ending, hopeful onboarding, focused task scenes, warm notes/memories, and a brighter technology tone for AI.
- Layered effects include soft clicks, pops, sweeps, whooshes, paper texture, camera-style accents, transitions and reveal cues. Effects duck under narration.
- Narration prefers an available English male system voice and uses a lower-pitched English fallback when one is unavailable. Actual voice selection and playback quality depend on the visitor's browser and operating system.
- The tour respects reduced-motion preferences and limits canvas pixel density on mobile and lower-memory devices.

## Premium onboarding and Google sign-in

- The account panel uses a responsive, high-contrast layout with a three-step setup indicator and clear field focus states.
- Valid name, email and password steps show a visible “Perfect” confirmation and are spoken by the narrator when audio is available.
- Successful tasks, notes, memories and events receive a short “Perfect” voice confirmation; captured errors are explained in plain language.
- Email/password sign-in remains available.
- Google Identity Services is integrated into the sign-in panel. The API verifies Google ID tokens server-side, checks the configured audience and verified email, and creates a Daythime session without trusting client-supplied profile data.
- To activate Google sign-in, set the Cloudflare Worker variable GOOGLE_CLIENT_ID to a Google OAuth 2.0 Web application client ID. In Google Cloud Console, add https://daythime.pages.dev as an authorised JavaScript origin. Until this is configured, the button explains that Google setup is pending and email sign-in remains available.

## Current feature boundaries

- Account creation and sign-in currently use email and password.
- Tasks, notes, memories and events are saved through the API.
- Daythime AI sends prompts to the assistant API.
- The file picker can select a local photo or document. Cloud file storage is not active.
- Gmail and Calendar connections are not active yet.

The tour describes the current interface and does not present planned integrations as working features.

## Voice narration

The tour currently uses the browser Speech Synthesis API for narration. The voice picker prefers English male voices and uses a lower-pitched English fallback if no matching voice is installed. Speech rate, pitch and music ducking are tuned for energetic but understandable delivery. Voice quality, accent and availability still depend on the visitor's browser and operating system; a consistent studio voice requires a licensed recorded or generated voice asset.
