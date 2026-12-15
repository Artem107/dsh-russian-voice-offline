/**
 * Standalone provider self-test (no DSH runtime required).
 *
 * Setup:
 *   GIGAAM_DATA_ROOT  absolute model cache directory (default ~/.dsh/speech-to-text/gigaam)
 *   GIGAAM_SHERPA_PATH absolute path to sherpa-onnx-node/sherpa-onnx.js (only needed outside DSH)
 *   GIGAAM_SAMPLE     optional canonical 16 kHz mono PCM16 WAV to transcribe
 *
 * The first run downloads the two model files (~305 MiB) and verifies their SHA-256.
 * Without GIGAAM_SAMPLE the script transcribes half a second of silence and expects empty text.
 */
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { resolve } from 'node:path'
import { GigaamProvider, resolveConfig } from '../index.js'

const dataRoot = resolve(process.env.GIGAAM_DATA_ROOT ?? join(homedir(), '.dsh', 'speech-to-text', 'gigaam'))
const config = resolveConfig({
  dataRoot,
  idleTimeoutMs: 0,
  debug: process.env.GIGAAM_DEBUG === '1',
})

const provider = new GigaamProvider(config, (message, error) => console.error(`[selftest] ${message}`, error ?? ''))

function waitForReady() {
  return new Promise((resolveReady, rejectReady) => {
    const check = () => {
      const state = provider.snapshot()
      if (state.phase === 'ready') {
        unsubscribe()
        resolveReady()
      } else if (state.phase === 'failed' || state.phase === 'cancelled') {
        unsubscribe()
        rejectReady(new Error(state.message ?? `Preparation ended as ${state.phase}`))
      }
    }
    const unsubscribe = provider.subscribe(check)
    check()
  })
}

function silentWave(seconds) {
  const samples = Math.round(seconds * 16000)
  const bytes = Buffer.alloc(44 + samples * 2)
  bytes.write('RIFF', 0, 'latin1')
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVE', 8, 'latin1')
  bytes.write('fmt ', 12, 'latin1')
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(16000, 24)
  bytes.writeUInt32LE(32000, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36, 'latin1')
  bytes.writeUInt32LE(samples * 2, 40)
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

let exitCode = 0
try {
  await provider.inspect()
  console.log('cache:', dataRoot, '->', provider.snapshot().phase)
  const ready = waitForReady()
  provider.prepare()
  await ready
  console.log('provider ready')

  const sample = process.env.GIGAAM_SAMPLE
  const audio = sample ? new Uint8Array(await readFile(resolve(sample))) : silentWave(0.5)
  const result = await provider.transcribe({ audio, language: 'auto' }, AbortSignal.timeout(180000))
  console.log(JSON.stringify(result, null, 2))
  if (!sample && result.text !== '') {
    throw new Error(`Silence must decode to an empty transcript, got ${JSON.stringify(result.text)}`)
  }
} catch (error) {
  console.error('[selftest] FAILED:', error instanceof Error ? error.message : error)
  exitCode = 1
} finally {
  await provider.dispose()
}
process.exitCode = exitCode
