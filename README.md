# Russian voice offline

**English** | [Русский](https://github.com/Artem107/dsh-russian-voice-offline/blob/main/README.ru.md)

Offline Russian speech recognition for **DeepSeek Harness**'s Voice input.

This plugin registers a local `speech-to-text` provider backed by [GigaAM v3](https://github.com/salute-developers/GigaAM) (end-to-end CTC, ONNX int8) and [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx). It plugs into the existing microphone button in the composer; after **Stop**, the recognized Russian text is inserted into the editable draft.

- Audio never leaves the computer.
- No API keys, accounts, telemetry, or update checks.
- After the one-time model download, recognition works completely offline.
- CPU only; about 320 MB of model files and roughly 0.5 GB of RAM while loaded.
- The composer adds an explicit **Offline/Online** recognition-mode switch and a **Microphone…** shortcut to the native Input device selector.

## Requirements

- DeepSeek Harness 0.3.x. The manifest declares `engines.dsh: "^0.3.0-rc.2"`; DSH 0.4 and later reject this version until it is updated.
- The shipped **Voice input** bundle (`@deepseek-ai/dsh-experimental-voice-input-bundle`) enabled. The microphone UI, composer insertion, and authenticated speech transport come from that bundle.
- The `sherpa-onnx-node` runtime that ships with DSH for its own SenseVoice provider. The plugin searches the DSH installation and the running launcher for it; `GIGAAM_SHERPA_PATH` is an explicit override.
- Provider registration, preparation, and transcription were verified through DSH 0.3.0-rc.2's speech service on Windows x64. Other platforms are untested here.

## Installation

This plugin is a provider for DSH's Voice input; it does not add its own microphone button.

### Step 1. Enable Voice input

1. Open **Plugins** in DSH.
2. Find the shipped **Voice input** bundle (`@deepseek-ai/dsh-experimental-voice-input-bundle`) and switch it on. If your build lists it as installable rather than installed, install it from the same page first.
3. After activation the composer should show a microphone icon between the model selector and the Send button.

Without this bundle the `speech-to-text` service is absent and the plugin cannot register its recognizer. You can enable Voice input before or after installing this plugin; if the provider does not activate, re-enable the plugin or restart DSH.

### Step 2. Install Russian voice offline

Choose one of these methods.

#### Option A — from GitHub

This option works when the repository is public, or when your Plugin Manager can authenticate to GitHub.

1. Open **Plugins → Installed → Add plugin**.
2. Enter the installation spec `github:Artem107/dsh-russian-voice-offline`. Some builds call this field the plugin spec or source.
3. Start the installation and wait until the Plugin Manager reports it as installed.
4. Make sure **Russian voice offline** is switched on.

An agent can do the same with `plugin_manager` and the spec `github:Artem107/dsh-russian-voice-offline`. If the dialog does not accept GitHub specs, or the repository is private, use Option B.

#### Option B — from a local checkout (verified)

1. Clone the repository, or use an existing checkout:

   ```bash
   git clone https://github.com/Artem107/dsh-russian-voice-offline.git
   ```

   A private repository requires GitHub authentication for the clone. If you already have the folder, skip this command.

2. In DSH open **Plugins → Installed → Add plugin** and select the checkout directory itself — the folder that contains `package.json`, `index.js`, and `cordis.patch.yml` — not its parent directory.
3. Install and enable **Russian voice offline**.

An agent can install the same checkout with `plugin_manager` `install_bundle` and the absolute package directory as the target.

Local installation links the folder; it does not copy it. Keep the folder in place. If you move or delete it, reinstall the plugin from the new location or from GitHub. This is the installation method used to verify this plugin on Windows x64.

### Step 3. Check the installation

- **Plugins → Installed** lists **Russian voice offline** and the plugin is enabled.
- The bundle inserts the `speech-to-text-gigaam-ru` row and overrides the defaults in the `speech-to-text` row.
- The ready provider appears as **GigaAM v3 (RU, offline)** in the Voice input details.

If the plugin page shows an error, or no provider appears, check that **Voice input** is installed and enabled. The bundle declares `speechToText` as a hard dependency; without the speech service it has nothing to register with.

If the Plugin Manager reports an incompatible version, the running DSH is outside the supported range. Use DSH 0.3.x or install a compatible plugin release.

### Step 4. Update and uninstall

- **Local checkout:** pull the new files (`git pull`), then re-enable the plugin or restart DSH. Changes on disk are picked up at the next profile recomposition.
- **GitHub install:** update or reinstall through the Plugin Manager when a new version is available.
- **Composer controls after an update:** refresh the DSH page (or re-enable the plugin) so the browser loads the current `client.js`. The Host provider reloads through profile recomposition.
- **Uninstall:** disable or remove the plugin in **Plugins**. The downloaded model stays in the model cache; delete that directory if you want the disk space back. Uninstalling this plugin does not uninstall Voice input.

After installation, continue with **First setup and model** below. The plugin cannot transcribe until the model files are present.

## First setup and model

The provider needs two model files. They are downloaded once and then verified and loaded locally.

### Automatic setup

1. Open **Plugins → Installed → Voice input → details**, or click the microphone in the composer.
2. The setup area may say **Go to setup**; open the Voice input details. For the **GigaAM v3 (RU, offline)** provider, choose **Download and prepare**.
3. The preparation downloads the files from Hugging Face or HF-Mirror, verifies their SHA-256, loads the model, and reports **Ready**.
4. Go back to the composer, click the microphone, allow microphone access, speak, and click **Stop**. The transcript is inserted into the draft.

The default data directory is resolved by `dshHomePath('speech-to-text', 'gigaam')`, normally `~/.dsh/speech-to-text/gigaam`. On Windows Desktop this is `%USERPROFILE%\.dsh\speech-to-text\gigaam`.

The two files are:

| File | Bytes | SHA-256 |
| --- | --- | --- |
| `gigaam_v3_e2e_ctc_int8.onnx` | 319,869,121 | `0aacb41f70f0f5aaac4b45dd430337b9e16b180f22c72af04db8516e7609c3c0` |
| `gigaam_v3_e2e_ctc_tokens.txt` | 2,006 | `f8eb9b115e2748db9c40a5897cae11dd0678cc0b40fd7e25f8c43b3bf28715e4` |

They come from the pinned revision `6888903da215c7735f51101d939f3bfa679fb2b8` of [`Smirnov75/GigaAM-v3-sherpa-onnx`](https://huggingface.co/Smirnov75/GigaAM-v3-sherpa-onnx).

### Manual and offline model installation

If the machine is offline, download the two files on another machine and place them in the data directory with exactly those names. Every download made by the plugin is checked against the hashes above. Files already present are accepted by size; place the files before starting the setup, then press **Download and prepare** so the provider verifies and loads them.

Linux or macOS:

```bash
mkdir -p ~/.dsh/speech-to-text/gigaam
BASE=https://huggingface.co/Smirnov75/GigaAM-v3-sherpa-onnx/resolve/6888903da215c7735f51101d939f3bfa679fb2b8
curl -L -o ~/.dsh/speech-to-text/gigaam/gigaam_v3_e2e_ctc_int8.onnx \
  "$BASE/gigaam_v3_e2e_ctc_int8.onnx"
curl -L -o ~/.dsh/speech-to-text/gigaam/gigaam_v3_e2e_ctc_tokens.txt \
  "$BASE/gigaam_v3_e2e_ctc_tokens.txt"
```

Windows PowerShell:

```powershell
$dir = Join-Path $env:USERPROFILE '.dsh\speech-to-text\gigaam'
New-Item -ItemType Directory -Force $dir | Out-Null
$base = 'https://huggingface.co/Smirnov75/GigaAM-v3-sherpa-onnx/resolve/6888903da215c7735f51101d939f3bfa679fb2b8'
curl.exe -L -o (Join-Path $dir 'gigaam_v3_e2e_ctc_int8.onnx') "$base/gigaam_v3_e2e_ctc_int8.onnx"
curl.exe -L -o (Join-Path $dir 'gigaam_v3_e2e_ctc_tokens.txt') "$base/gigaam_v3_e2e_ctc_tokens.txt"
```

If the plugin was installed before the files were placed, trigger **Download and prepare** once or re-enable the plugin so it inspects the cache again.

### Provider and language selection

The bundle patch sets `speech-to-text.defaultProvider` to `gigaam-v3-local` and `language` to `ru`, so the GigaAM provider is selected explicitly by default. A saved provider or language choice in the Voice input details wins over these defaults. If the microphone is still using another recognizer, open **Plugins → Installed → Voice input → details** and choose **GigaAM v3 (RU, offline)** and Russian.

The default download sources are Hugging Face followed by HF-Mirror. A manual source selection in the details restricts that preparation attempt to one source and disables fallback. The sources are configurable through `modelOrigins` (see Configuration).

The bundle also sets `autoOrder` to `gigaam-v3-local`, `deepseek-asr`, `sensevoice-local`. Choosing **Automatic** in Voice input details may therefore select another ready provider, including a cloud provider, when the local model is not prepared. The default is an explicit GigaAM selection, not Automatic.

## Usage

### Composer controls

The voice controls in the composer toolbar work together with the microphone button:

- **Offline | Online** selects the recognizer the microphone uses. **Offline** selects GigaAM v3 on this computer; its green dot and pressed state show that local recognition is active. **Online** selects the DeepSeek cloud recognizer; its amber dot and hover tooltip name the cloud provider. The choice is saved as the Voice input provider preference and survives a restart.
- **Microphone…** opens the Voice input details page, where the native **Input device** selector lists the system default and the available microphones. Voice input remembers the chosen device and uses it for later recordings.

These controls are absent when the shipped Voice input bundle is not active: there is no microphone service or speech Remote for them to drive. The Offline/Online switch only changes the selected provider; preparing a local model and signing in for cloud recognition remain separate steps.

### Dictating

1. Click the microphone in the composer.
2. Allow microphone access if the system or browser asks for it.
3. Speak Russian. The recording continues until you click **Stop**.
4. Click **Stop**. The recognized text is inserted into the draft.
5. Edit the transcript if needed and send the message normally. **Cancel** or `Escape` discards the recording.

Voice input cancels an active capture when its window loses focus or the tab becomes hidden; keep the chat window focused while dictating.

The Voice input transport caps one recording at 120 seconds and 4 MiB by default. The provider accepts up to `maxAudioSeconds` (300 by default); raising the provider limit alone does not raise the transport limit. To allow longer recordings, change the `api-speech-to-text` row as well.

## Configuration

Provider and language choice are ordinary Voice input preferences and are saved through its details page. Advanced provider settings live in the provider's row configuration.

The row has no Config schema; the patch row is the supported surface. To change a value, add an override entry to the profile patch:

```yaml
- id: speech-to-text-gigaam-ru
  config:
    dataRoot: !!js dshHomePath('speech-to-text', 'gigaam')
    threads: 2
```

The profile patch is `cordis.patch.yml` in the profile directory, normally `~/.dsh/profiles/<profile>/cordis.patch.yml`; Desktop profiles usually use `~/.dsh/profiles/desktop/cordis.patch.yml`. Do not put this override in `cordis.yml`; that file is the empty profile root. A patch entry replaces the row's complete config, so keep `dataRoot` in an override. Save the file and restart DSH if the change is not picked up live.

| Field | Default | Meaning |
| --- | --- | --- |
| `providerId` | `gigaam-v3-local` | Registered provider id. Must match `speech-to-text.defaultProvider` if you change it. |
| `dataRoot` | required | Absolute directory for the model cache. |
| `modelOrigins` | `["https://huggingface.co", "https://hf-mirror.com"]` | Base URLs tried in order. A manual source choice in the UI disables fallback for that attempt. |
| `threads` | `4` | sherpa-onnx intra-op CPU threads. |
| `idleTimeoutMs` | `300000` | Release the loaded worker after this much inactivity; `0` keeps it loaded. |
| `maxAudioSeconds` | `300` | Reject a longer decoded WAV before inference. The Voice input transport has its own smaller default limit. |
| `maxSegmentSeconds` | `20` | Long speech is cut into pause-aligned windows no longer than this. |
| `progressIntervalMs` | `100` | Download progress publication interval. |
| `debug` | `false` | Log each decoded window's text to the Host log. `GIGAAM_DEBUG=1` in the Host environment has the same effect. |

`GIGAAM_SHERPA_PATH` can point to `sherpa-onnx-node/sherpa-onnx.js` when automatic resolution fails. Set it in the environment of the DSH Host process and restart DSH.

## How it works

The browser records the microphone through the Voice input UI and sends a canonical 16 kHz mono PCM16 WAV to the local DSH Host over the authenticated speech transport. The Host calls the selected provider. This plugin writes the WAV to a private worker message, where sherpa-onnx runs GigaAM v3 on the CPU, decodes long recordings in pause-aligned windows, and returns the final text. The text enters the ordinary composer draft; the plugin adds no message, tool, or prompt to the Agent.

## Privacy and network

The plugin's only network access is the one-time HTTPS download of the two model files from the configured origins. Those requests carry no credentials, cookies, or telemetry. If the files are pre-seeded, the plugin makes no network requests at all. Set `debug: true` only when you want recognized window text written to the Host log; audio is never logged.

The recording is sent from the browser to the local DSH Host over the authenticated Voice input transport, decoded in a worker thread, and not written to disk by this plugin. Audio never goes to an LLM or a transcription service. Recognized text enters the ordinary composer draft; when you send the message, it follows your normal model route. If you open DSH Web from another device, the audio travels between that browser and the Host as part of the normal DSH connection.

## Limitations

- GigaAM v3 targets Russian. The model card lists Russian and English, but this plugin advertises only `auto` and `ru`; English accuracy is not guaranteed.
- Only complete-recording transcription is supported. There are no streaming captions; text appears after **Stop**.
- Inference is CPU-only in this version.
- The plugin adds no number-to-digits post-processing. The end-to-end model supplies capitalization and punctuation; spoken number words may remain words.
- DSH Voice input caps a recording at 120 seconds and 4 MiB by default. This plugin accepts up to `maxAudioSeconds`; raising the transport limits requires changing the `api-speech-to-text` row as well.
- The first recording after the worker is released loads the model again. The idle timeout is configurable.
- The speech-to-text service is experimental in DSH 0.3.x. Future DSH releases may require a compatible update of this bundle.
- The composer microphone UI, the added Offline/Online switch, and the Microphone… button were registered in the client slot, but their visual and click behavior was not exercised during automated verification.
- The **Microphone…** button opens the Input device selector in Voice input details; it does not open an inline device menu. The **Offline/Online** switch changes the selected provider, but it does not download the local model or sign in for cloud recognition.

## Troubleshooting

- **Could not find sherpa-onnx-node** — set `GIGAAM_SHERPA_PATH` to the absolute path of `sherpa-onnx-node/sherpa-onnx.js` in the DSH installation, or install `sherpa-onnx-node` where Node resolution can find it.
- **Plugin page reports an incompatible version** — the DSH version is outside `^0.3.0-rc.2`; use DSH 0.3.x or a compatible plugin release.
- **Plugin is installed but no provider appears** — enable the shipped Voice input bundle first. If it was enabled after this plugin, re-enable this plugin or restart DSH.
- **Model download fails behind a firewall** — pick HF-Mirror in the source picker, configure another reachable `modelOrigins` entry, or pre-seed the files in `dataRoot`.
- **GigaAM model is not prepared** — open the Voice input details and use **Download and prepare**, or place the two files in `dataRoot` first.
- **Recognition still uses another provider** — a saved Voice input selection can override the bundle defaults. Open **Plugins → Installed → Voice input → details** and choose **GigaAM v3 (RU, offline)** and Russian. Automatic selection can also choose another ready provider.
- **No microphone or no microphone permission** — confirm Voice input is enabled and allow microphone access in the operating system. The button is provided by Voice input, not by this plugin.
- **The first recording after a pause is slow** — the worker was released after idle time and is loading the model again.
- **Recording cancels when the window loses focus** — Voice input cancels an active capture on window blur or a hidden tab; keep the chat window focused while dictating.
- **Configuration changes are ignored** — edit the profile's `cordis.patch.yml` (not `cordis.yml`), include the complete `dataRoot` in the override, then restart DSH if the change is not live.

## Development and self-test

The provider can be exercised without DSH through its worker. The first run without a cached model downloads the two model files and verifies their hashes.

Linux or macOS:

```bash
GIGAAM_DATA_ROOT=/path/to/model-cache \
GIGAAM_SHERPA_PATH=/path/to/node_modules/sherpa-onnx-node/sherpa-onnx.js \
GIGAAM_SAMPLE=/path/to/16k-mono-sample.wav \
node scripts/selftest.mjs
```

Windows PowerShell:

```powershell
$env:GIGAAM_DATA_ROOT = "$env:USERPROFILE\.dsh\speech-to-text\gigaam"
$env:GIGAAM_SHERPA_PATH = "C:\path\to\node_modules\sherpa-onnx-node\sherpa-onnx.js"
$env:GIGAAM_SAMPLE = "C:\path\to\sample.wav"
node scripts/selftest.mjs
```

Without `GIGAAM_SAMPLE`, the script decodes half a second of silence and requires an empty transcript. `GIGAAM_SHERPA_PATH` is only needed when automatic resolution cannot find the runtime; under DSH the plugin normally resolves it from the installation. The script prints the transcript, audio duration, and inference duration.

## Model and credits

- [GigaAM v3](https://github.com/salute-developers/GigaAM) by ai-sage — MIT license.
- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) by k2-fsa — Apache-2.0 license.
- ONNX conversion: [Smirnov75/GigaAM-v3-sherpa-onnx](https://huggingface.co/Smirnov75/GigaAM-v3-sherpa-onnx) — MIT license.
- Prior art and integration validation: [OldSchool686/dsh-gigaam-stt](https://github.com/OldSchool686/dsh-gigaam-stt), an independent community plugin for the same model. This plugin is not affiliated with it; its public implementation informed the pause-window segmentation approach.
- Voice input and the `speechToText` service are part of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).

The model files are not included in this repository. The plugin itself is MIT-licensed; see `LICENSE`.
