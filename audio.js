/**
 * Audio helpers shared by the Host provider and the recognition worker.
 * The Voice input transport always sends a canonical 16 kHz mono PCM16 WAV.
 */

export const WAVE_ERROR = 'Audio must be a canonical 16 kHz mono PCM16 WAV recording'

/**
 * Validate the canonical WAV contract and return its duration in seconds.
 * @param {Uint8Array} audio complete recording.
 * @param {number} maxSeconds upper bound in seconds.
 * @returns {number}
 */
export function parseWave(audio, maxSeconds = Infinity) {
  const bytes = audio instanceof Uint8Array ? audio : new Uint8Array(audio)
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (
    buffer.byteLength < 44 ||
    buffer.toString('latin1', 0, 4) !== 'RIFF' ||
    buffer.readUInt32LE(4) !== buffer.byteLength - 8 ||
    buffer.toString('latin1', 8, 12) !== 'WAVE' ||
    buffer.toString('latin1', 12, 16) !== 'fmt ' ||
    buffer.readUInt32LE(16) !== 16 ||
    buffer.readUInt16LE(20) !== 1 ||
    buffer.readUInt16LE(22) !== 1 ||
    buffer.readUInt32LE(24) !== 16000 ||
    buffer.readUInt32LE(28) !== 32000 ||
    buffer.readUInt16LE(32) !== 2 ||
    buffer.readUInt16LE(34) !== 16 ||
    buffer.toString('latin1', 36, 40) !== 'data' ||
    buffer.readUInt32LE(40) !== buffer.byteLength - 44 ||
    (buffer.byteLength - 44) % 2 !== 0
  ) {
    throw new Error(WAVE_ERROR)
  }
  const audioSeconds = (buffer.byteLength - 44) / 32000
  if (audioSeconds > maxSeconds) throw new Error(`Audio exceeds ${maxSeconds} seconds`)
  return audioSeconds
}

/**
 * Convert the PCM16 payload of an already validated canonical WAV to mono float samples.
 * @param {Uint8Array} audio canonical WAV bytes.
 * @returns {Float32Array}
 */
export function pcm16ToFloat32(audio) {
  const bytes = audio instanceof Uint8Array ? audio : new Uint8Array(audio)
  const data = new DataView(bytes.buffer, bytes.byteOffset + 44, bytes.byteLength - 44)
  const samples = new Float32Array(data.byteLength >> 1)
  for (let index = 0; index < samples.length; index++) {
    samples[index] = data.getInt16(index << 1, true) / 32768
  }
  return samples
}

const FRAME_SAMPLES = 160 // 10 ms at 16 kHz
const MIN_PAUSE_FRAMES = 25 // 0.25 s of quiet is enough to cut
const SEARCH_FRAMES = 300 // search the last 3 s of a window for a pause
const SILENCE_FLOOR = 0.008 // absolute RMS floor below which a frame is silence
const SILENCE_CEILING = 0.03 // never treat quieter-than-this speech as silence

function frameRms(samples) {
  const count = Math.floor(samples.length / FRAME_SAMPLES)
  const rms = new Float32Array(count)
  for (let frame = 0; frame < count; frame++) {
    let energy = 0
    const start = frame * FRAME_SAMPLES
    for (let offset = 0; offset < FRAME_SAMPLES; offset++) {
      const sample = samples[start + offset]
      energy += sample * sample
    }
    rms[frame] = Math.sqrt(energy / FRAME_SAMPLES)
  }
  return rms
}

function silenceThreshold(rms) {
  const sorted = Array.from(rms).sort((left, right) => left - right)
  const quiet = sorted[Math.floor(sorted.length * 0.2)] ?? 0
  return Math.min(SILENCE_CEILING, Math.max(SILENCE_FLOOR, quiet * 2.5))
}

function longestPauseCenter(rms, from, to, threshold) {
  let center = -1
  let longest = 0
  let run = -1
  const consider = (start, end) => {
    const length = end - start
    if (length > longest) {
      longest = length
      center = start + (length >> 1)
    }
  }
  for (let frame = from; frame < to; frame++) {
    if (rms[frame] < threshold) {
      if (run < 0) run = frame
      continue
    }
    if (run >= 0) {
      consider(run, frame)
      run = -1
    }
  }
  if (run >= 0) consider(run, to)
  return longest >= MIN_PAUSE_FRAMES ? center : -1
}

/**
 * Split an utterance into pause-aligned windows no longer than maxSeconds.
 * Leading and trailing silence is dropped; long audio is decoded in bounded windows
 * so a single pass never exceeds the recognizer's safe memory and frame budget.
 * @param {Float32Array} samples mono 16 kHz samples.
 * @param {number} maxSeconds desired window length.
 * @returns {{start: number, end: number}[]} sample ranges.
 */
export function splitSpeech(samples, maxSeconds = 20) {
  const rms = frameRms(samples)
  if (rms.length === 0) return []
  const threshold = silenceThreshold(rms)
  const maxFrames = Math.max(MIN_PAUSE_FRAMES * 4, Math.floor(maxSeconds * 100))

  let first = 0
  while (first < rms.length && rms[first] < threshold) first++
  if (first >= rms.length) return []

  const ranges = []
  let start = first
  while (start < rms.length) {
    const limit = start + maxFrames
    if (limit >= rms.length) {
      ranges.push({ start: start * FRAME_SAMPLES, end: samples.length })
      break
    }
    const searchFrom = Math.max(start + MIN_PAUSE_FRAMES, limit - SEARCH_FRAMES)
    const cut = longestPauseCenter(rms, searchFrom, limit, threshold)
    const endFrame = cut >= 0 ? cut : limit
    ranges.push({ start: start * FRAME_SAMPLES, end: endFrame * FRAME_SAMPLES })

    let next = endFrame
    while (next < rms.length && rms[next] < threshold) next++
    if (next >= rms.length) break
    start = next
  }
  return ranges.filter(range => range.end - range.start >= FRAME_SAMPLES * 5)
}
