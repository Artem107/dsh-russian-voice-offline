# Russian voice offline

Offline Russian speech recognition for **DeepSeek Harness**'s Voice input.

This plugin registers a local `speech-to-text` provider backed by [GigaAM v3](https://github.com/salute-developers/GigaAM) (end-to-end CTC, ONNX int8) and [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx). It plugs into the existing microphone button in the composer; after **Stop**, the recognized Russian text is inserted into the editable draft.

- Audio never leaves the computer.
- No API keys, accounts, telemetry, or update checks.
- After the one-time model download, recognition works completely offline.
- CPU only; about 320 MB of model files and roughly 0.5 GB of RAM while loaded.

## Requirements

- DeepSeek Harness 0.3.x. The manifest declares `engines.dsh: "^0.3.0-rc.2"`; DSH 0.4 and later will refuse to load this version until it is updated.
- The shipped **Voice input** bundle (`@deepseek-ai/dsh-experimental-voice-input-bundle`) enabled. The microphone UI, composer insertion, and authenticated speech transport come from that bundle.
- The `sherpa-onnx-node` runtime that ships with DSH for its own SenseVoice provider. The plugin searches the DSH installation and the running launcher for it; an explicit override is available through `GIGAAM_SHERPA_PATH`.
- Provider self-test verified with DSH 0.3.0-rc.2's sherpa-onnx runtime on Windows x64; other platforms are untested here.

## Install

1. Make sure **Voice input** is installed and enabled in **Plugins** (the shipped experimental bundle).
2. In **Plugins → Installed → Add plugin**, install this package from its local checkout directory. An agent can do the same with `plugin_manager` and the absolute package directory.
3. Enable the bundle if the plugin manager has not enabled it already.

The bundle patch does three things:

- sets `speech-to-text.defaultProvider` to `gigaam-v3-local`;
- sets `autoOrder` to `gigaam-v3-local`, `deepseek-asr`, `sensevoice-local` and `language` to `ru`;
- inserts the `speech-to-text-gigaam-ru` row with `dataRoot` under the DSH home.

The override of the `speech-to-text` row is intentional: the default is GigaAM, so an unprepared local model shows the setup prompt instead of silently sending audio to a cloud provider. The Voice input details page can still select another provider or language; a saved choice wins over these defaults.

## First setup

Click the microphone in the composer, or open **Plugins → Installed → Voice input → details**. For the GigaAM provider, use **Download and prepare**. The preparation downloads two files, verifies their SHA-256, loads the model, and reports **Ready**. The microphone tooltip and the transcription status name the local provider once it is selected.

The default data directory is resolved by `dshHomePath('speech-to-text', 'gigaam')`, normally `~/.dsh/speech-to-text/gigaam`:

- `gigaam_v3_e2e_ctc_int8.onnx` — 319,869,121 bytes, SHA-256 `0aacb41f70f0f5aaac4b45dd430337b9e16b180f22c72af04db8516e7609c3c0`
- `gigaam_v3_e2e_ctc_tokens.txt` — 2,006 bytes, SHA-256 `f8eb9b115e2748db9c40a5897cae11dd0678cc0b40fd7e25f8c43b3bf28715e4`

The files come from the pinned revision `6888903da215c7735f51101d939f3bfa679fb2b8` of [`Smirnov75/GigaAM-v3-sherpa-onnx`](https://huggingface.co/Smirnov75/GigaAM-v3-sherpa-onnx). `modelOrigins` defaults to Hugging Face followed by HF-Mirror; the source picker can restrict a preparation attempt to one advertised origin.

To install the model on an air-gapped machine, place both files in the data directory with those names and sizes. Existing files are accepted by size; every download is checked against the hashes above. Then open the Voice input details and let preparation verify and load the model.

Once ready: click the microphone, speak Russian, and click **Stop**. The transcript is inserted into the draft; edit it if needed and send as usual. **Cancel** or `Escape` discards the recording.

## Configuration

The row has no Config schema; the patch row configuration is the supported surface. To change a value, add an entry to the profile's patch layer:

```yaml
- id: speech-to-text-gigaam-ru
  config:
    dataRoot: !!js dshHomePath('speech-to-text', 'gigaam')
    threads: 2
```

A patch entry replaces the row's complete config, so keep `dataRoot` in an override.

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

`GIGAAM_SHERPA_PATH` can point to `sherpa-onnx-node/sherpa-onnx.js` when automatic resolution fails.

## Privacy and network

The plugin's only network access is the one-time HTTPS download of the two model files from the configured origins. Those requests carry no credentials, cookies, or telemetry. If the files are pre-seeded, the plugin makes no network requests at all.

The recording is sent from the browser to the local DSH Host over the authenticated Voice input transport, decoded in a worker thread, and not written to disk by this plugin. Audio never goes to an LLM or a transcription service. Recognized text enters the ordinary composer draft; when you send the message, it follows your normal model route. If you open DSH Web from another device, the audio travels between that browser and the Host as part of the normal DSH connection.

## Model and credits

- [GigaAM v3](https://github.com/salute-developers/GigaAM) by ai-sage — MIT license.
- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) by k2-fsa — Apache-2.0 license.
- ONNX conversion: [Smirnov75/GigaAM-v3-sherpa-onnx](https://huggingface.co/Smirnov75/GigaAM-v3-sherpa-onnx) — MIT license.
- Prior art and integration validation: [OldSchool686/dsh-gigaam-stt](https://github.com/OldSchool686/dsh-gigaam-stt), an independent community plugin for the same model. This plugin is not affiliated with it; its public implementation informed the pause-window segmentation approach.
- Voice input and the `speechToText` service are part of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).

The model files are not included in this repository. The plugin itself is MIT-licensed; see `LICENSE`.

## Limitations

- GigaAM v3 targets Russian. The model card lists Russian and English, but this plugin advertises only `auto` and `ru`; English accuracy is not guaranteed.
- Only complete-recording transcription is supported. There are no streaming captions; text appears after **Stop**.
- Inference is CPU-only in this version.
- The plugin adds no number-to-digits post-processing. The end-to-end model supplies capitalization and punctuation; spoken number words may remain words.
- DSH Voice input caps a recording at 120 seconds and 4 MiB by default. This plugin accepts up to `maxAudioSeconds`; raising the transport limits requires changing the `api-speech-to-text` row as well.
- The first recording after the worker is released loads the model again. The idle timeout is configurable.
- The speech-to-text service is experimental in DSH 0.3.x. Future DSH releases may require a compatible update of this bundle.

## Troubleshooting

- **`Could not find sherpa-onnx-node`** — set `GIGAAM_SHERPA_PATH` to the absolute path of `sherpa-onnx-node/sherpa-onnx.js` in the DSH installation, or install `sherpa-onnx-node` where Node resolution can find it.
- **Model download fails behind a firewall** — pick HF-Mirror in the source picker, configure another reachable `modelOrigins` entry, or pre-seed the files in `dataRoot`.
- **No microphone or provider** — enable the shipped Voice input bundle first. This plugin does not add its own microphone control.
- **Recognition still uses another provider** — a saved Voice input selection can override the bundle defaults. Open **Plugins → Installed → Voice input → details** and choose **GigaAM v3 (RU, offline)** and Russian.
- **The first recording after a pause is slow** — the worker was released after idle time and is loading the model again.
- **Recording cancels when the window loses focus** — Voice input cancels an active capture on window blur or a hidden tab; keep the chat window focused while dictating.

## Self-test

The provider can be exercised without DSH through its worker:

```bash
GIGAAM_DATA_ROOT=/path/to/model-cache \
GIGAAM_SHERPA_PATH=/path/to/node_modules/sherpa-onnx-node/sherpa-onnx.js \
GIGAAM_SAMPLE=/path/to/16k-mono-sample.wav \
node scripts/selftest.mjs
```

Without `GIGAAM_SAMPLE`, the script decodes half a second of silence and requires an empty transcript. The first run without a cached model downloads the two model files and verifies their hashes.

## Русский

**Русская речь офлайн** — локальное распознавание русской речи для «Голосового ввода» DeepSeek Harness. Микрофон в поле ввода остаётся тем же; после кнопки **Stop** текст с пунктуацией и заглавными буквами вставляется в черновик.

- Требуется DSH 0.3.x и включённый встроенный плагин **Голосовой ввод**.
- Установите этот бандл из локальной папки через **Plugins → Installed → Add plugin**, включите его. Патч бандла делает провайдера `gigaam-v3-local` выбором по умолчанию и ставит язык `ru`.
- При первой настройке нажмите на микрофон или откройте **Plugins → Installed → Голосовой ввод → details** и выберите **Download and prepare**. Модель (около 305 МиБ, два файла) один раз скачивается с Hugging Face или HF-Mirror и проверяется по SHA-256. Каталог по умолчанию — `~/.dsh/speech-to-text/gigaam`.
- Дальше интернет для распознавания не нужен: звук обрабатывается на процессоре в локальном worker-процессе и не отправляется в облако. В сеть уходит только одноразовая загрузка модели.
- Распознавание рассчитано на русский язык; английский не заявляется. Потоковой расшифровки нет — текст появляется после **Stop**. Ограничение записи по умолчанию — 120 секунд и 4 МиБ; лимит задаёт транспорт «Голосового ввода», а не этот плагин.
- Если в настройках «Голосового ввода» ранее был выбран другой распознаватель, выберите **GigaAM v3 (RU, offline)** и язык «Русский».
- Для полностью офлайн-установки положите два файла модели из раздела выше в `dataRoot` с теми же именами и размерами.
- Справка по ошибкам и настройкам — в английской части выше; исходная модель и движок распространяются под лицензиями MIT и Apache-2.0 соответственно.
