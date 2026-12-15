/**
 * Offline Russian speech-to-text provider for DeepSeek Harness Voice input.
 * The recognizer is GigaAM v3 (end-to-end CTC, int8) run by sherpa-onnx on the Host CPU.
 * Activation only inspects the model cache; downloading and loading are explicit preparation tasks.
 * Run scripts/selftest.mjs for a standalone provider test outside the DSH runtime.
 */
import { createHash } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { mkdir, open, rename, rm, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { parseWave } from './audio.js'

const MODEL_REPOSITORY = 'Smirnov75/GigaAM-v3-sherpa-onnx'
const MODEL_REVISION = '6888903da215c7735f51101d939f3bfa679fb2b8'
const ASSETS = Object.freeze([
  Object.freeze({
    key: 'model',
    name: 'gigaam_v3_e2e_ctc_int8.onnx',
    bytes: 319869121,
    sha256: '0aacb41f70f0f5aaac4b45dd430337b9e16b180f22c72af04db8516e7609c3c0',
  }),
  Object.freeze({
    key: 'tokens',
    name: 'gigaam_v3_e2e_ctc_tokens.txt',
    bytes: 2006,
    sha256: 'f8eb9b115e2748db9c40a5897cae11dd0678cc0b40fd7e25f8c43b3bf28715e4',
  }),
])

const DEFAULT_ORIGINS = Object.freeze(['https://huggingface.co', 'https://hf-mirror.com'])
const STEP_KINDS = Object.freeze(['check', 'model', 'verify', 'load'])
const RECORDABLE = new Set(['ready', 'standby', 'waking'])
const MAX_PENDING = 4
const PROVIDER_NAME = 'GigaAM v3 (RU, offline)'
const LANGUAGES = Object.freeze(['auto', 'ru'])
const PREPARED_ERROR = 'GigaAM model is not prepared. Open the Voice input plugin details and choose Download and prepare.'

function messageOf(error) {
  if (error instanceof Error) {
    const cause = error.cause
    const suffix = cause && typeof cause === 'object' && 'code' in cause && cause.code ? ` (${String(cause.code)})` : ''
    return `${error.message}${suffix}`
  }
  return String(error)
}

function abortReason(signal) {
  const reason = signal.reason
  return reason instanceof Error ? reason : new Error(typeof reason === 'string' ? reason : 'Speech operation cancelled')
}

function toInteger(value, fallback, minimum, maximum, label) {
  const resolved = value === undefined ? fallback : value
  if (!Number.isInteger(resolved) || resolved < minimum || resolved > maximum) {
    throw new Error(`dsh-russian-voice-offline: ${label} must be an integer between ${minimum} and ${maximum}`)
  }
  return resolved
}

function toOrigins(value) {
  const source = value === undefined ? DEFAULT_ORIGINS : value
  if (!Array.isArray(source) || source.length === 0) {
    throw new Error('dsh-russian-voice-offline: modelOrigins must be a non-empty array')
  }
  const origins = []
  for (const item of source) {
    if (typeof item !== 'string' || item.length === 0) {
      throw new Error('dsh-russian-voice-offline: every model origin must be a non-empty string')
    }
    const parsed = new URL(item)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error(`dsh-russian-voice-offline: unsupported model origin: ${item}`)
    }
    const normalized = item.replace(/\/+$/, '')
    if (!origins.includes(normalized)) origins.push(normalized)
  }
  return origins
}

/**
 * Validate the patch row configuration. The row has no Config schema, so this is the validation boundary.
 * @param {Record<string, unknown>} raw row config.
 * @returns {object} normalized configuration used by the provider.
 */
export function resolveConfig(raw) {
  const config = raw && typeof raw === 'object' ? raw : {}
  const dataRoot = config.dataRoot
  if (typeof dataRoot !== 'string' || !isAbsolute(dataRoot)) {
    throw new Error('dsh-russian-voice-offline: dataRoot must be an absolute directory path')
  }
  const providerId = config.providerId ?? 'gigaam-v3-local'
  if (typeof providerId !== 'string' || providerId === 'auto' || !/^[A-Za-z0-9_-]{1,32}$/.test(providerId)) {
    throw new Error('dsh-russian-voice-offline: providerId must match [A-Za-z0-9_-] and be at most 32 characters')
  }
  const debug = config.debug ?? false
  if (typeof debug !== 'boolean') throw new Error('dsh-russian-voice-offline: debug must be a boolean')
  return {
    providerId,
    dataRoot,
    modelOrigins: toOrigins(config.modelOrigins),
    threads: toInteger(config.threads, 4, 1, 64, 'threads'),
    idleTimeoutMs: toInteger(config.idleTimeoutMs, 300000, 0, 86400000, 'idleTimeoutMs'),
    maxAudioSeconds: toInteger(config.maxAudioSeconds, 300, 1, 3600, 'maxAudioSeconds'),
    maxSegmentSeconds: toInteger(config.maxSegmentSeconds, 20, 5, 180, 'maxSegmentSeconds'),
    progressIntervalMs: toInteger(config.progressIntervalMs, 100, 0, 60000, 'progressIntervalMs'),
    debug,
  }
}

function assetUrl(origin, asset) {
  return `${origin}/${MODEL_REPOSITORY}/resolve/${MODEL_REVISION}/${asset.name}`
}

function resolveSherpa() {
  const override = process.env.GIGAAM_SHERPA_PATH
  if (override) {
    const candidate = isAbsolute(override) ? override : join(process.cwd(), override)
    if (existsSync(candidate)) {
      if (candidate.endsWith('.js') || candidate.endsWith('.cjs')) return candidate
      const entry = join(candidate, 'sherpa-onnx.js')
      if (existsSync(entry)) return entry
    }
    throw new Error(`GIGAAM_SHERPA_PATH does not point to sherpa-onnx-node/sherpa-onnx.js or its package directory: ${override}`)
  }

  const anchors = [import.meta.url]
  if (process.env.DSH_INSTALL_DIR) anchors.push(join(process.env.DSH_INSTALL_DIR, 'package.json'))
  for (const path of [process.argv[1], process.execPath]) {
    if (!path) continue
    try { anchors.push(realpathSync(path)) } catch { /* the launcher path may not be readable */ }
  }

  const tried = []
  for (const anchor of anchors) {
    try {
      return createRequire(anchor).resolve('sherpa-onnx-node')
    } catch (error) {
      tried.push(`${anchor}: ${error && typeof error === 'object' && 'code' in error ? String(error.code) : 'error'}`)
    }
  }

  // Bundled DSH packages resolve from the installation even when the Host does not export
  // DSH_INSTALL_DIR. Use their manifest as another anchor for the shared sherpa-onnx-node.
  for (const specifier of [
    '@deepseek-ai/dsh-experimental-speech-to-text-sensevoice/package.json',
    '@deepseek-ai/dsh-experimental-speech-to-text/package.json',
  ]) {
    try {
      const manifest = createRequire(import.meta.url).resolve(specifier)
      try {
        return createRequire(manifest).resolve('sherpa-onnx-node')
      } catch (error) {
        tried.push(`${specifier}: ${error && typeof error === 'object' && 'code' in error ? String(error.code) : 'error'}`)
      }
    } catch (error) {
      tried.push(`${specifier}: ${error && typeof error === 'object' && 'code' in error ? String(error.code) : 'error'}`)
    }
  }

  const seeds = [dirname(fileURLToPath(import.meta.url)), process.cwd()]
  if (process.env.DSH_INSTALL_DIR) seeds.push(process.env.DSH_INSTALL_DIR)
  for (const path of [process.argv[1], process.execPath]) {
    if (!path) continue
    try { seeds.push(dirname(realpathSync(path))) } catch { /* ignored */ }
  }
  for (const seed of seeds) {
    let directory = seed
    for (;;) {
      const candidate = join(directory, 'node_modules', 'sherpa-onnx-node', 'sherpa-onnx.js')
      if (existsSync(candidate)) return candidate
      const parent = dirname(directory)
      if (parent === directory) break
      directory = parent
    }
  }

  throw new Error(
    'Could not find sherpa-onnx-node. Set GIGAAM_SHERPA_PATH to the absolute path of sherpa-onnx-node/sherpa-onnx.js. ' +
    `Resolution attempts: ${tried.join('; ') || 'none'}`,
  )
}

/** One GigaAM recognizer with Host-owned preparation, serialized inference, and idle release. */
export class GigaamProvider {
  #config
  #warn
  #state
  #steps
  #listeners = new Set()
  #lifetime = new AbortController()
  #inspection
  #preparing
  #worker
  #loading
  #pendingRequests = new Map()
  #nextId = 1
  #tail = Promise.resolve()
  #pendingJobs = 0
  #idleTimer
  #lastProgressAt = 0
  #sherpaPath

  constructor(config, warn = (message, error) => console.warn(message, error)) {
    this.#config = config
    this.#warn = warn
    this.#steps = STEP_KINDS.map(kind => ({ kind, status: 'pending' }))
    this.#state = { phase: 'checking', startedAt: Date.now(), steps: this.#stepsSnapshot() }
    this.info = {
      id: config.providerId,
      name: PROVIDER_NAME,
      location: 'host-local',
      languages: LANGUAGES,
      downloadSources: config.modelOrigins,
      setupEstimate: {
        recommendedDiskBytes: 340000000,
        expectedMemoryBytes: 600000000,
        minimumMinutes: 1,
        maximumMinutes: 10,
      },
    }
    this.preparation = {
      snapshot: () => this.snapshot(),
      subscribe: listener => this.subscribe(listener),
      prepare: options => this.prepare(options),
      cancel: () => this.cancel(),
    }
  }

  /** @returns current Host-owned preparation state. */
  snapshot() {
    return this.#state
  }

  /**
   * Observe preparation changes.
   * @param {() => void} listener invalidation callback.
   * @returns {() => void} subscription disposer.
   */
  subscribe(listener) {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }

  #stepsSnapshot() {
    return this.#steps.map(step => ({ ...step }))
  }

  #setStep(kind, status) {
    const step = this.#steps.find(item => item.kind === kind)
    if (step) step.status = status
  }

  #markRunningSteps(status) {
    for (const step of this.#steps) if (step.status === 'running') step.status = status
  }

  #resetStepsForPrepare() {
    this.#setStep('check', 'complete')
    this.#setStep('model', 'pending')
    this.#setStep('verify', 'pending')
    this.#setStep('load', 'pending')
  }

  #resetStepsForStandby() {
    this.#setStep('check', 'complete')
    this.#setStep('model', 'complete')
    this.#setStep('verify', 'complete')
    this.#setStep('load', 'pending')
  }

  #publish(state) {
    const previous = this.#state
    if (
      state.phase === 'downloading' &&
      previous.phase === 'downloading' &&
      state.resource === previous.resource &&
      state.completedBytes !== state.totalBytes
    ) {
      const now = performance.now()
      if (now - this.#lastProgressAt < this.#config.progressIntervalMs) return
      this.#lastProgressAt = now
    } else {
      this.#lastProgressAt = performance.now()
    }
    this.#state = { ...state, steps: this.#stepsSnapshot() }
    for (const listener of [...this.#listeners]) {
      try { listener() } catch (error) { this.#warn('Speech preparation listener failed', error) }
    }
  }

  /** Inspect cached resources on activation; never downloads or loads the model. */
  inspect() {
    if (!this.#inspection) this.#inspection = this.#runInspect()
    return this.#inspection
  }

  async #runInspect() {
    this.#steps = STEP_KINDS.map(kind => ({ kind, status: kind === 'check' ? 'running' : 'pending' }))
    this.#publish({ phase: 'checking', startedAt: Date.now(), step: 'check' })
    try {
      const missing = await this.#missingAssets()
      if (this.#lifetime.signal.aborted) return
      this.#setStep('check', 'complete')
      if (missing.length === 0) {
        this.#setStep('model', 'complete')
        this.#setStep('verify', 'complete')
        this.#setStep('load', 'pending')
        this.#publish({ phase: 'standby' })
      } else {
        this.#publish({ phase: 'unprepared' })
      }
    } catch (error) {
      if (this.#lifetime.signal.aborted) return
      this.#setStep('check', 'failed')
      this.#publish({ phase: 'failed', message: messageOf(error) })
    }
  }

  #assetPath(asset) {
    return join(this.#config.dataRoot, asset.name)
  }

  async #missingAssets() {
    const missing = []
    for (const asset of ASSETS) {
      try {
        const info = await stat(this.#assetPath(asset))
        if (!info.isFile() || info.size !== asset.bytes) missing.push(asset)
      } catch (error) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
          missing.push(asset)
          continue
        }
        throw error
      }
    }
    return missing
  }

  async #downloadAsset(asset, explicitOrigin, signal, onProgress) {
    const origins = explicitOrigin === undefined ? this.#config.modelOrigins : [explicitOrigin]
    const target = this.#assetPath(asset)
    const part = `${target}.part`
    const failures = []
    for (const origin of origins) {
      if (signal.aborted) throw abortReason(signal)
      try {
        await rm(part, { force: true })
        const response = await fetch(assetUrl(origin, asset), { signal, redirect: 'follow' })
        if (!response.ok || response.body === null) throw new Error(`HTTP ${response.status}`)
        const handle = await open(part, 'w')
        const hash = createHash('sha256')
        let bytes = 0
        try {
          for await (const chunk of response.body) {
            if (signal.aborted) throw abortReason(signal)
            const data = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk)
            hash.update(data)
            bytes += data.byteLength
            await handle.write(data)
            onProgress?.(bytes)
          }
        } finally {
          await handle.close()
        }
        if (bytes !== asset.bytes) throw new Error(`downloaded ${bytes} bytes, expected ${asset.bytes}`)
        const digest = hash.digest('hex')
        if (digest !== asset.sha256) throw new Error(`SHA-256 mismatch (${digest})`)
        await rm(target, { force: true })
        await rename(part, target)
        return
      } catch (error) {
        await rm(part, { force: true }).catch(() => {})
        if (signal.aborted) throw abortReason(signal)
        failures.push(`${origin}: ${messageOf(error)}`)
      }
    }
    throw new Error(`Could not download ${asset.name}: ${failures.join('; ')}`)
  }

  /**
   * Start or join Host-owned preparation.
   * @param {{ downloadSource?: string }} [options] optional task-local model origin.
   */
  prepare(options = {}) {
    this.#lifetime.signal.throwIfAborted()
    const source = options?.downloadSource
    if (source !== undefined && !this.#config.modelOrigins.includes(source)) {
      throw new Error(`Unknown GigaAM model source: ${source}`)
    }
    const active = this.#preparing
    if (active) {
      if (active.downloadSource !== source) throw new Error('Cancel GigaAM preparation before changing its download source')
      return
    }
    if (this.#worker?.loaded || this.#loading || this.#pendingJobs > 0) return
    clearTimeout(this.#idleTimer)
    const task = { abort: new AbortController(), downloadSource: source, promise: undefined }
    this.#preparing = task
    task.promise = this.#runPrepare(task).finally(() => {
      if (this.#preparing === task) this.#preparing = undefined
      this.#scheduleIdle()
    })
  }

  async #runPrepare(task) {
    const signal = AbortSignal.any([task.abort.signal, this.#lifetime.signal])
    try {
      signal.throwIfAborted()
      if (this.#inspection) await this.#inspection
      signal.throwIfAborted()
      this.#resetStepsForPrepare()
      const missing = await this.#missingAssets()
      if (missing.length > 0) {
        this.#setStep('model', 'running')
        await mkdir(this.#config.dataRoot, { recursive: true })
        for (const asset of missing) {
          signal.throwIfAborted()
          this.#publish({
            phase: 'downloading',
            step: 'model',
            resource: asset.name,
            completedBytes: 0,
            totalBytes: asset.bytes,
          })
          await this.#downloadAsset(asset, task.downloadSource, signal, completedBytes => {
            this.#publish({
              phase: 'downloading',
              step: 'model',
              resource: asset.name,
              completedBytes,
              totalBytes: asset.bytes,
            })
          })
        }
      }
      this.#setStep('model', 'complete')
      signal.throwIfAborted()

      this.#setStep('verify', 'running')
      this.#publish({ phase: 'checking', startedAt: Date.now(), step: 'verify' })
      const incomplete = await this.#missingAssets()
      if (incomplete.length > 0) {
        throw new Error(`GigaAM model files are missing or incomplete: ${incomplete.map(asset => asset.name).join(', ')}`)
      }
      this.#setStep('verify', 'complete')
      signal.throwIfAborted()

      this.#setStep('load', 'running')
      await this.#startWorker(signal, 'loading')
    } catch (error) {
      if (this.#lifetime.signal.aborted) return
      if (signal.aborted) {
        this.#markRunningSteps('cancelled')
        this.#publish({ phase: 'cancelled' })
      } else {
        this.#markRunningSteps('failed')
        this.#publish({ phase: 'failed', message: messageOf(error) })
      }
    }
  }

  /** Cancel unfinished preparation; completed readiness is retained. @returns after settlement. */
  async cancel() {
    const task = this.#preparing
    if (!task || this.#worker?.loaded) return
    if (!task.abort.signal.aborted) {
      this.#publish({ phase: 'cancelling', startedAt: Date.now() })
      task.abort.abort(new Error('GigaAM preparation cancelled'))
    }
    await task.promise
    if (this.#state.phase === 'cancelling') {
      if (this.#worker?.loaded) {
        this.#publish({ phase: 'ready' })
      } else {
        this.#markRunningSteps('cancelled')
        this.#publish({ phase: 'cancelled' })
      }
    }
  }

  /**
   * Transcribe one canonical WAV without starting a download.
   * @param {{ audio: Uint8Array, language: string }} input provider-pinned recording.
   * @param {AbortSignal} signal caller cancellation.
   * @returns {Promise<{text: string, audioSeconds: number, inferenceSeconds: number}>} final transcript.
   */
  async transcribe(input, signal) {
    const combined = AbortSignal.any([signal, this.#lifetime.signal])
    combined.throwIfAborted()
    const audioSeconds = parseWave(input.audio, this.#config.maxAudioSeconds)
    // A preparation can still be settling its bookkeeping while its worker is already loaded and ready.
    if (this.#preparing && this.#state.phase !== 'ready') {
      throw new Error('GigaAM model preparation is running; wait for it to finish')
    }
    if (this.#inspection) await this.#inspection
    combined.throwIfAborted()
    if (!RECORDABLE.has(this.#state.phase)) throw new Error(PREPARED_ERROR)
    if (this.#pendingJobs >= MAX_PENDING) throw new Error('GigaAM transcription queue is full')

    try {
      return await this.#enqueue(async runSignal => {
        if (!this.#worker?.loaded) await this.#startWorker(runSignal, 'waking')
        const result = await this.#request(new Uint8Array(input.audio), runSignal)
        return {
          text: String(result.text ?? '').trim(),
          audioSeconds,
          inferenceSeconds: Number.isFinite(result.inferenceSeconds) ? result.inferenceSeconds : 0,
        }
      }, combined)
    } catch (error) {
      if (combined.aborted) {
        if (!this.#lifetime.signal.aborted) await this.#settleCancelledTranscription()
        throw abortReason(combined)
      }
      if (!this.#lifetime.signal.aborted) {
        const entry = this.#worker
        if (entry) await this.#terminateWorker(entry)
        this.#markRunningSteps('failed')
        this.#publish({ phase: 'failed', message: messageOf(error) })
      }
      throw error
    }
  }

  #enqueue(task, signal) {
    clearTimeout(this.#idleTimer)
    this.#pendingJobs++
    const run = this.#tail.then(async () => {
      try {
        signal.throwIfAborted()
        return await task(signal)
      } finally {
        this.#pendingJobs--
        if (this.#pendingJobs === 0) this.#scheduleIdle()
      }
    })
    this.#tail = run.then(() => undefined, () => undefined)
    return run
  }

  #scheduleIdle() {
    clearTimeout(this.#idleTimer)
    this.#idleTimer = undefined
    const delay = this.#config.idleTimeoutMs
    if (delay <= 0 || !this.#worker || !this.#worker.loaded || this.#pendingJobs > 0 || this.#preparing || this.#state.phase !== 'ready') return
    this.#idleTimer = setTimeout(() => {
      this.#idleTimer = undefined
      if (this.#pendingJobs > 0 || this.#preparing || !this.#worker) return
      const entry = this.#worker
      void this.#terminateWorker(entry).then(() => {
        if (this.#lifetime.signal.aborted || this.#worker) return
        this.#resetStepsForStandby()
        this.#publish({ phase: 'standby' })
      }).catch(error => this.#warn('GigaAM idle worker cleanup failed', error))
    }, delay)
    this.#idleTimer.unref?.()
  }

  async #settleCancelledTranscription() {
    if (this.#lifetime.signal.aborted || this.#preparing || this.#pendingJobs > 0 || this.#worker || this.#loading) return
    try {
      const missing = await this.#missingAssets()
      if (missing.length === 0) {
        this.#resetStepsForStandby()
        this.#publish({ phase: 'standby' })
      } else {
        this.#publish({ phase: 'unprepared' })
      }
    } catch {
      // Leave the current state intact when the cache cannot be inspected.
    }
  }

  #resolveSherpa() {
    if (!this.#sherpaPath) this.#sherpaPath = resolveSherpa()
    return this.#sherpaPath
  }

  async #startWorker(signal, phase) {
    signal.throwIfAborted()
    if (this.#worker?.loaded) return
    if (this.#loading) {
      await this.#loading
      signal.throwIfAborted()
      return
    }
    const starting = this.#spawnWorker(signal, phase)
    this.#loading = starting
    try {
      await starting
    } finally {
      if (this.#loading === starting) this.#loading = undefined
    }
  }

  async #spawnWorker(signal, phase) {
    signal.throwIfAborted()
    const missing = await this.#missingAssets()
    if (missing.length > 0) {
      throw new Error(`GigaAM model files are missing or incomplete: ${missing.map(asset => asset.name).join(', ')}`)
    }
    const sherpaPath = this.#resolveSherpa()
    const thread = new Worker(new URL('./worker.js', import.meta.url), {
      workerData: {
        sherpaPath,
        modelPath: this.#assetPath(ASSETS[0]),
        tokensPath: this.#assetPath(ASSETS[1]),
        threads: this.#config.threads,
        maxAudioSeconds: this.#config.maxAudioSeconds,
        maxSegmentSeconds: this.#config.maxSegmentSeconds,
        debug: this.#config.debug,
      },
    })
    const entry = this.#newWorkerEntry(thread)
    this.#worker = entry
    const onAbort = () => { void this.#terminateWorker(entry) }
    signal.addEventListener('abort', onAbort, { once: true })
    try {
      this.#setStep('load', 'running')
      this.#publish({ phase, startedAt: Date.now(), step: 'load' })
      thread.postMessage({ type: 'load' })
      await entry.load
      signal.throwIfAborted()
      this.#setStep('load', 'complete')
      this.#publish({ phase: 'ready' })
    } catch (error) {
      await this.#terminateWorker(entry)
      if (signal.aborted) throw abortReason(signal)
      throw error
    } finally {
      signal.removeEventListener('abort', onAbort)
    }
  }

  #newWorkerEntry(thread) {
    const entry = {
      thread,
      stopping: false,
      loaded: false,
      loadSettled: false,
      termination: undefined,
    }
    entry.load = new Promise((resolve, reject) => {
      entry.settleLoad = error => {
        if (entry.loadSettled) return
        entry.loadSettled = true
        if (error) reject(error)
        else resolve()
      }
    })
    entry.load.catch(() => {})
    thread.on('message', message => this.#onWorkerMessage(entry, message))
    thread.on('error', error => this.#failWorker(entry, error))
    thread.on('exit', code => {
      if (!entry.stopping) this.#failWorker(entry, new Error(`GigaAM worker exited unexpectedly (code ${code})`))
    })
    return entry
  }

  #onWorkerMessage(entry, message) {
    if (!message || typeof message !== 'object') return
    if (message.type === 'loaded') {
      if (entry.stopping || entry.loadSettled) return
      entry.loaded = true
      entry.settleLoad()
      return
    }
    if (message.type === 'load-failed') {
      if (entry.stopping) return
      entry.settleLoad(new Error(message.message ?? 'GigaAM model failed to load'))
      return
    }
    if (message.type === 'result' || message.type === 'error') {
      const pendingRequest = this.#pendingRequests.get(message.id)
      if (!pendingRequest) return
      if (message.type === 'error') pendingRequest.reject(new Error(message.message ?? 'GigaAM transcription failed'))
      else pendingRequest.resolve({ text: message.text, inferenceSeconds: message.inferenceSeconds })
    }
  }

  #failWorker(entry, error) {
    if (entry.stopping) return
    entry.stopping = true
    if (this.#worker === entry) this.#worker = undefined
    const wasLoaded = entry.loaded
    entry.settleLoad(error)
    if (wasLoaded) {
      const hadPending = this.#pendingRequests.size > 0
      this.#rejectAllPending(error)
      if (!hadPending && !this.#lifetime.signal.aborted) {
        this.#markRunningSteps('failed')
        this.#publish({ phase: 'failed', message: messageOf(error) })
      }
    }
    void this.#terminateWorker(entry)
  }

  #terminateWorker(entry) {
    if (!entry) return Promise.resolve()
    entry.stopping = true
    if (this.#worker === entry) this.#worker = undefined
    if (!entry.loadSettled) entry.settleLoad(new Error('GigaAM worker stopped'))
    if (!entry.termination) {
      entry.termination = entry.thread.terminate().then(
        () => undefined,
        error => { this.#warn('GigaAM worker termination failed', error) },
      )
    }
    return entry.termination
  }

  #rejectAllPending(error) {
    for (const pendingRequest of [...this.#pendingRequests.values()]) pendingRequest.reject(error)
  }

  async #request(wav, signal) {
    const entry = this.#worker
    if (!entry || !entry.loaded) throw new Error('GigaAM worker is not ready')
    signal.throwIfAborted()
    const id = this.#nextId++
    return await new Promise((resolve, reject) => {
      let settled = false
      const cleanup = () => { signal.removeEventListener('abort', onAbort) }
      const onAbort = () => {
        if (settled) return
        settled = true
        this.#pendingRequests.delete(id)
        signal.removeEventListener('abort', onAbort)
        void this.#terminateWorker(entry).finally(() => {
          reject(abortReason(signal))
        })
      }
      const settle = (error, value) => {
        if (settled) return
        settled = true
        this.#pendingRequests.delete(id)
        cleanup()
        if (error) reject(error)
        else resolve(value)
      }
      this.#pendingRequests.set(id, {
        resolve: value => { settle(undefined, value) },
        reject: error => { settle(error) },
      })
      signal.addEventListener('abort', onAbort, { once: true })
      const copy = new Uint8Array(wav)
      try {
        entry.thread.postMessage({ type: 'transcribe', id, wav: copy }, [copy.buffer])
      } catch (error) {
        settle(error)
      }
    })
  }

  /** Stop all work and release the worker. The provider cannot be reused after disposal. */
  async dispose() {
    this.#lifetime.abort(new Error('GigaAM provider disposed'))
    clearTimeout(this.#idleTimer)
    this.#idleTimer = undefined
    const task = this.#preparing
    if (task) {
      task.abort.abort(new Error('GigaAM provider disposed'))
      await task.promise.catch(() => {})
    }
    await this.#tail.catch(() => {})
    const entry = this.#worker
    if (entry) {
      this.#rejectAllPending(new Error('GigaAM provider disposed'))
      await this.#terminateWorker(entry).catch(error => this.#warn('GigaAM worker cleanup failed', error))
    }
    this.#listeners.clear()
  }
}

export const name = 'dsh-russian-voice-offline'
export const inject = ['speechToText']

/**
 * Register the GigaAM provider with the speech service. Activation performs no network downloads.
 * @param {import('@deepseek-ai/cordis').Context} ctx plugin context.
 * @param {Record<string, unknown>} config validated row config.
 */
export function apply(ctx, config) {
  const provider = new GigaamProvider(resolveConfig(config), (message, error) => {
    const logger = ctx.logger
    if (logger && typeof logger.warn === 'function') logger.warn(message, error)
    else console.warn(message, error)
  })
  ctx.effect(() => {
    const unregister = ctx.speechToText.register(provider)
    void provider.inspect()
    return async () => {
      const removing = unregister()
      await provider.dispose()
      await removing
    }
  })
}
