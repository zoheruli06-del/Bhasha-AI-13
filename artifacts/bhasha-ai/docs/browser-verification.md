# Voice and camera browser verification

This pass covers the browser-dependent parts of Bhasha AI without changing the
text translation request or response flow.

## Browser matrix

| Browser | Voice input | Target-language speech | Camera / image input | Result |
| --- | --- | --- | --- | --- |
| Chrome Android | Uses `webkitSpeechRecognition` where available. Test English, Bengali, and Arabic with the microphone permission prompt. | Uses an exact target locale first, then a same-language voice. Shows a read/copy fallback when no target-language voice exists. | `capture="environment"` opens the camera; the same input can fall back to the photo picker. | Requires a physical Android device for the final permission and installed-voice check. |
| Safari iPhone / iPad | Speech recognition is not assumed. The app shows the unsupported-browser message when the API is absent. | Uses `speechSynthesis` only when Safari exposes a matching target-language voice; otherwise shows the read/copy fallback. | Camera capture and the photo picker use the same `image/*` input. Denied access is covered by the on-screen settings/picker guidance. | Requires a physical iOS device for the final permission and voice check. |
| Desktop Chrome | Uses `SpeechRecognition` or `webkitSpeechRecognition` when exposed. Verify English, Bengali, and Arabic support independently because installed recognition services vary. | Selects an exact locale match, then a same-language match; missing voices are reported clearly. | File input covers image selection; OCR progress, blurry/no-text errors, and successful text extraction are shown inline. | Chromium-compatible implementation verified locally; microphone and OCR outcomes remain device-dependent. |
| Desktop Edge | Same feature detection and error handling as Chromium-based browsers. | Uses the installed Edge/OS voice list and the same target-language matching. | File input and OCR fallback behavior match desktop Chrome. | Requires a physical Edge run for the final microphone and installed-voice check. |

## Implemented browser-specific adjustments

- Speech recognition continues to use both `SpeechRecognition` and
  `webkitSpeechRecognition`, with locale mapping for English (`en-US`),
  Bengali (`bn-BD`), and Arabic (`ar-SA`).
- TTS now assigns a matching target-language voice when one exists. It checks
  exact locale matches before same-language matches so, for example, `bn-IN`
  can satisfy Bengali when `bn-BD` is unavailable.
- When no target-language voice is exposed, the Listen action does not silently
  use an unrelated default voice. It tells the user that speech is unavailable
  for that language and that the translation can still be read or copied.
- The camera control keeps `capture="environment"` for mobile camera capture
  while retaining the normal image picker fallback. The existing guidance
  covers denied camera permission and selecting an existing image.
- OCR keeps its existing clearer-image and no-text messages; no text
  translation behavior was changed.

## Local verification limits

The development environment provides Chromium but not physical Android/iOS
devices or a separate Edge/Safari runtime. The final matrix items that depend
on browser permission prompts, installed speech services, and device cameras
must be repeated on those devices before release.