# Voice Text in Cinny

This fork of [Cinny](https://github.com/cinnyapp/cinny) adds voice-backed text messages from
[Voice Text](https://github.com/jhlusko/voicetext): text is the message, and the original recording
is an optional, encrypted layer behind it.

- **Sending:** the 🎤 button next to Send records, the Voice Text server transcribes the recording
  (Whisper), and the words land in the message box to edit. The recording is encrypted in the
  browser and uploaded while you edit; sending adds a `🔊 Hear original · N s: <link>` line. The
  decryption key is in the link's `#k=` fragment, so the Voice Text server never sees it. In
  encrypted rooms the whole line, key included, is inside the encrypted event.
- **Reading:** a message ending in that line shows its text with each sentence tappable to hear
  just that sentence, plus a speaker button for the whole recording. Other Matrix clients show the
  text and the link, which opens the Voice Text web player.
- **Who can record:** the Voice Text server's `ALLOWED_MATRIX_USERS`. The app proves the user's
  Matrix identity to it with a Matrix OpenID token.

Code: `src/app/features/voice/` (format, recording, upload, playback),
`src/app/components/message/VoiceText.tsx` (message view),
`src/app/features/room/VoiceMicButton.tsx` (composer button), and small hooks in
`MsgTypeRenderers.tsx`, `RoomInput.tsx` and `hooks/useSendMessage.ts`.

Build setting: `VITE_VOICE_BASE`, the Voice Text server's URL (default
`https://voicetext.voicetext-worker.workers.dev`).

Hosting: `wrangler.jsonc` deploys `dist/` as a static Cloudflare Worker (build `npm run build`,
deploy `npx wrangler deploy`).

Test: `tests/voice/voice.e2e.cjs` (its header lists what it needs).

Licence: AGPL-3.0-only, as upstream. Anyone using a hosted copy of this fork can get its source
here.

## Custom colours

Settings → General → Custom Colours: each person picks a background and an accent colour, and the
app switches to the **Custom** theme. Every other shade (hover, pressed, borders, text, tinted
highlights) is worked out from those two so that all text keeps at least 4.5:1 contrast (WCAG AA). A
mid-tone background is moved toward black or white to make room for that. Success, warning and
error colours come from the built-in light or dark theme, whichever suits the background. The
colours are saved in the browser, like Cinny's other appearance settings, so each device has its
own.

Code: `src/app/theme/customTheme.ts`, with hooks in `hooks/useTheme.ts`, `pages/ThemeManager.tsx`
and `features/settings/general/General.tsx`. Tests: `tests/theme/` (a contrast check over 20,000
random colour pairs, and an end-to-end test of the setting).
