# Audiobook Studio
A local-first, full-cast audiobook editor. No API keys, subscriptions or server-side speech synthesis.

## Start
Open the GitHub Pages deployment (Settings → Pages → Deploy from a branch → main / root). Or download the source, open a terminal inside this folder and run:

```bash
python3 -m http.server 8080
```

Then open http://localhost:8080 in desktop Chrome or Edge. Do not open index.html directly from the file system, because module workers need HTTP. Mobile browsers may run out of memory.

## Voice engine
This reuses the model and browser worker approach from ThumbSync Studio's ScriptFilm: kokoro-js 1.2.1, Kokoro 82M v1.0 ONNX (q8 WASM), with 28 selectable US/UK English voices. The four original voices are included. No account or per-character cost. The first run downloads the model, libraries and voice weights from public CDNs/model hosts; subsequent runs can reuse browser cache. An internet connection may still be required for uncached assets. Text is passed to the local browser worker; it isn't sent to a paid TTS API. Review the model and voice licences before commercial release.

## Workflow
1. Import your own book (TXT, MD, EPUB, DOCX or PDF with selectable text) or paste text. DRM-protected EPUBs and scanned PDFs are not supported.
2. Review detected chapters and character labels. The parser detects explicit `Name: Dialogue` lines and common English quote attribution; unnamed speakers are marked Unassigned. It does not reliably infer complex dialogue. Correct those in the editor. For best accuracy use named script lines. Blank lines are ignored, chapter headings are metadata, and quotation delimiters are removed from spoken text.
3. Select a voice per character, preview it, and tune speed. Delivery presets modify pacing only, not true emotion conditioning; line gain and pause are separate.
4. Mark scenes with New scene. Set each background to Auto, a built-in mood, Silence, or an uploaded licensed track. Auto uses keyword-based scene mood detection, not a music AI model. Built-in scores and effects are synthesized original procedural audio, not recordings or MusicGen. Add chimes, knocks, thunder and footsteps as one-shot cues. These are simple stylized effects; upload real music/ambience for richer results.
5. Render each chapter or all chapters sequentially; download WAV or MP3. Download the individual chapter files and optionally assemble M4B locally using the helper below.

The project autosaves in this browser, and Save project exports portable JSON containing script/cast/mix settings. Uploaded soundtracks and rendered speech clips are kept separately in IndexedDB on the current browser; re-upload soundtrack files if moving computers (reassign the scene score to the new upload). Clearing site data removes cached audio and autosave. Finished chapter downloads are not part of the project file.

For long novels, render one chapter at a time, download each, then use the assembler. Model inference can be slow; render time depends on your hardware. WAV and MP3 are mono at 24 kHz, suitable for previews or further mastering; commercial distributors may impose additional requirements and may restrict synthetic narration.

## Optional local dialogue analysis
Install and run Ollama and download a model separately (e.g. `ollama pull qwen2.5:3b`). The browser calls only http://127.0.0.1:11434/api/chat. Use the app through localhost to avoid HTTPS mixed content. On the Ollama server allow the exact app origin (e.g. set `OLLAMA_ORIGINS=http://localhost:8080` before starting Ollama). Do not expose Ollama to the Internet. Enter the installed model in the app and analyze the current chapter. Review suggestions; they can be wrong. This is optional; no Ollama or paid API is needed for manual casting and rendering.

## Chaptered audiobook export
Install FFmpeg (macOS: `brew install ffmpeg`; Windows: use the official FFmpeg distribution).
```bash
python3 assemble.py "01-Chapter 1.wav" "02-Chapter 2.wav" --title "My Book" --author "Author" -o MyBook.m4b
```
The helper accepts WAV or MP3 inputs in the specified order, creates real chapter markers and encodes AAC in an M4B container.

## Run tests
```bash
node test.mjs
```
Core tests check the parser, voice catalogue, scene grouping, mood detection, speech splitting, resampling, audio mixing and WAV encoding. Model downloads and real synthesis are integration dependencies that must be tested on the target browser.

## Dependencies
- Kokoro 82M / kokoro-js (same version as ScriptFilm)
- JSZip (EPUB), Mammoth (DOCX), PDF.js (PDF), lamejs (MP3): loaded only when necessary
- Optional local Ollama and FFmpeg
- Native Web Audio, Web Workers, IndexedDB
