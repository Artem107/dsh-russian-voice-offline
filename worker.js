/**
 * Recognition worker thread. Loads sherpa-onnx + GigaAM once, then decodes complete WAV recordings.
 * The Host serializes requests; this worker only handles one inference at a time.
 */
import { createRequire } from 'node:module'
import { parentPort, workerData } from 'node:worker_threads'
import { parseWave, pcm16ToFloat32, splitSpeech } from './audio.js'

const {
  sherpaPath,
  modelPath,
  tokensPath,
  threads,
  maxAudioSeconds,
  maxSegmentSeconds,
  debug,
} = workerData

const debugEnabled = debug === true || process.env.GIGAAM_DEBUG === '1'
const log = message => {
  if (debugEnabled) console.error(`[dsh-russian-voice-offline] ${message}`)
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

let recognizer

function loadRecognizer() {
  const sherpa = createRequire(sherpaPath)(sherpaPath)
  recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 64 },
    modelConfig: {
      nemoCtc: { model: modelPath },
      tokens: tokensPath,
      numThreads: threads,
      provider: 'cpu',
      debug: 0,
    },
  })
}

function transcribe(wav) {
  parseWave(wav, maxAudioSeconds)
  const samples = pcm16ToFloat32(wav)
  const ranges = splitSpeech(samples, maxSegmentSeconds)
  const parts = []
  for (const range of ranges) {
    const stream = recognizer.createStream()
    stream.acceptWaveform({ sampleRate: 16000, samples: samples.subarray(range.start, range.end) })
    recognizer.decode(stream)
    const text = String(recognizer.getResult(stream).text ?? '').trim()
    log(`${((range.end - range.start) / 16000).toFixed(2)}s window -> ${JSON.stringify(text)}`)
    if (text) parts.push(text)
  }
  return parts.join(' ').trim()
}

parentPort.on('message', message => {
  if (!message || typeof message !== 'object') return
  if (message.type === 'load') {
    if (recognizer) {
      parentPort.postMessage({ type: 'loaded' })
      return
    }
    try {
      loadRecognizer()
      parentPort.postMessage({ type: 'loaded' })
    } catch (error) {
      parentPort.postMessage({ type: 'load-failed', message: messageOf(error) })
    }
    return
  }
  if (message.type !== 'transcribe') return
  if (!recognizer) {
    parentPort.postMessage({ type: 'error', id: message.id, message: 'GigaAM recognizer is not loaded' })
    return
  }
  const started = performance.now()
  try {
    const text = transcribe(message.wav)
    parentPort.postMessage({
      type: 'result',
      id: message.id,
      text,
      inferenceSeconds: (performance.now() - started) / 1000,
    })
  } catch (error) {
    parentPort.postMessage({ type: 'error', id: message.id, message: messageOf(error) })
  }
})
