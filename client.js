/**
 * Composer controls for the offline Russian voice provider.
 * Adds an explicit Offline/Online recognition-mode toggle and a shortcut to the
 * native Input device selector in the shipped Voice input details.
 */
window.__ModuleLoader__.load({
  id: 'dsh-russian-voice-offline',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'russian-voice-offline'
    const VOICE_INPUT_BUNDLE = '@deepseek-ai/dsh-experimental-voice-input-bundle'
    const GIGAAM_ID = 'gigaam-v3-local'
    const LOCALE_IDS = ['zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt']

    const en = {
      mode: 'Recognition mode',
      offline: 'Offline',
      online: 'Online',
      offlineTitle: 'Local recognition: {provider}. Audio is processed on this computer.',
      onlineTitle: 'Cloud recognition: {provider}. Audio is sent to the cloud.',
      offlineUnavailable: 'Local recognition is unavailable.',
      onlineUnavailable: 'Cloud recognition is unavailable.',
      loading: 'Loading recognition mode…',
      microphone: 'Microphone…',
      microphoneTitle: 'Choose the microphone in Voice input settings.',
      microphoneUnavailable: 'Voice input settings are unavailable.',
      switchError: 'Could not switch recognition mode.',
    }
    const ru = {
      mode: 'Режим распознавания',
      offline: 'Офлайн',
      online: 'Онлайн',
      offlineTitle: 'Локальное распознавание: {provider}. Аудио обрабатывается на этом компьютере.',
      onlineTitle: 'Облачное распознавание: {provider}. Аудио отправляется в облако.',
      offlineUnavailable: 'Локальное распознавание недоступно.',
      onlineUnavailable: 'Облачное распознавание недоступно.',
      loading: 'Загрузка режима распознавания…',
      microphone: 'Микрофон…',
      microphoneTitle: 'Выбрать микрофон в настройках «Голосового ввода».',
      microphoneUnavailable: 'Настройки «Голосового ввода» недоступны.',
      switchError: 'Не удалось переключить режим распознавания.',
    }

    const CSS = `
.dsh-ru-voice-controls { display: inline-flex; align-items: center; gap: 6px; flex: none; font-family: inherit; }
.dsh-ru-voice-toggle { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: transparent; }
.dsh-ru-voice-toggle button { appearance: none; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 1; padding: 5px 8px; border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.dsh-ru-voice-toggle button:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.dsh-ru-voice-toggle button[aria-pressed="true"] { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-weight: 600; box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l2); }
.dsh-ru-voice-toggle button:focus-visible, .dsh-ru-voice-mic:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dsh-ru-voice-toggle button:disabled, .dsh-ru-voice-mic:disabled { opacity: 0.45; cursor: default; }
.dsh-ru-voice-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); flex: none; }
.dsh-ru-voice-toggle button[aria-pressed="true"] .dsh-ru-voice-dot[data-mode="offline"] { background: var(--dsw-alias-state-success-primary); }
.dsh-ru-voice-toggle button[aria-pressed="true"] .dsh-ru-voice-dot[data-mode="online"] { background: var(--dsw-alias-state-warn-primary); }
.dsh-ru-voice-mic { appearance: none; border: 1px solid var(--dsw-alias-border-l1); background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 1; height: 28px; padding: 0 9px; border-radius: 8px; cursor: pointer; display: inline-flex; align-items: center; white-space: nowrap; }
.dsh-ru-voice-mic:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.dsh-ru-voice-error { color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 1; cursor: help; }
`

    const inject = ['remote', 'locale', 'slots']

    function isOfflineProvider(provider) {
      return provider.location === 'host-local' && (
        provider.id === GIGAAM_ID || provider.name.includes('GigaAM') || provider.languages.includes('ru')
      )
    }

    function apply(ctx) {
      // The speech Remote is mounted by the Voice input client. Wait for it so these
      // controls disappear together with that UI when Voice input is disabled.
      ctx.inject(['remote.speech', 'slots', 'locale'], (scope) => {
        const dictionaries = { zh: en, en, ja: en, es: en, fr: en, de: en, ru, pt: en }
        scope.effect(() => scope.locale.register(NS, dictionaries))

        const speech = scope.remote.speech
        const getNavigation = () => scope.get('pluginNavigation')

        function VoiceControls({ t }) {
          const [catalog, setCatalog] = React.useState(null)
          const [catalogError, setCatalogError] = React.useState(null)
          const [busy, setBusy] = React.useState(false)
          const [actionError, setActionError] = React.useState(null)
          const mounted = React.useRef(true)

          const refresh = React.useCallback(async () => {
            try {
              const result = await speech.catalog()
              if (!mounted.current) return
              if (result.ok) {
                setCatalog(result.value)
                setCatalogError(null)
              } else {
                setCatalogError(result.error?.message ?? 'Speech catalog unavailable')
              }
            } catch (error) {
              if (mounted.current) setCatalogError(error instanceof Error ? error.message : String(error))
            }
          }, [])

          React.useEffect(() => {
            mounted.current = true
            void refresh()
            // The catalog is a small Host snapshot. Refresh on focus and while visible so a
            // provider change made by the Voice input UI is reflected here even without a stream.
            const interval = setInterval(() => { if (!document.hidden) void refresh() }, 3000)
            const focus = () => { void refresh() }
            const visibility = () => { if (!document.hidden) void refresh() }
            window.addEventListener('focus', focus)
            document.addEventListener('visibilitychange', visibility)
            return () => {
              mounted.current = false
              clearInterval(interval)
              window.removeEventListener('focus', focus)
              document.removeEventListener('visibilitychange', visibility)
            }
          }, [refresh])

          const providers = catalog?.providers ?? []
          const local = providers.find(isOfflineProvider)
          const cloud = providers.find(provider => provider.id === 'deepseek-asr')
            ?? providers.find(provider => provider.location === 'cloud')
          const selected = catalog
            ? providers.find(provider => provider.id === catalog.selection.providerId)
            : undefined
          const offlineActive = selected?.location === 'host-local'
          const onlineActive = selected?.location === 'cloud'
          const navigation = getNavigation()
          const microphoneAvailable = Boolean(navigation && typeof navigation.openBundle === 'function')

          const switchTo = React.useCallback(async (target) => {
            if (!target || busy) return
            if (catalog?.selection.mode === 'explicit' && catalog.selection.providerId === target.id) return
            setBusy(true)
            setActionError(null)
            try {
              const result = await speech.configure({ providerId: target.id })
              if (!result.ok) throw result.error
              if (mounted.current) {
                setCatalog(current => current === null ? current : {
                  ...current,
                  selection: { ...current.selection, mode: 'explicit', providerId: target.id },
                })
              }
              await refresh()
            } catch (error) {
              if (mounted.current) setActionError(error instanceof Error ? error.message : String(error))
            } finally {
              if (mounted.current) setBusy(false)
            }
          }, [busy, catalog, refresh])

          const openMicrophone = () => {
            const service = getNavigation()
            if (service && typeof service.openBundle === 'function') service.openBundle(VOICE_INPUT_BUNDLE)
          }

          const titleFor = (kind, provider) => {
            if (!catalog) return catalogError ?? t('loading')
            if (!provider) return t(kind === 'offline' ? 'offlineUnavailable' : 'onlineUnavailable')
            return t(kind === 'offline' ? 'offlineTitle' : 'onlineTitle', { provider: provider.name })
          }

          const offlineButton = h('button', {
            type: 'button',
            'aria-pressed': offlineActive,
            disabled: !catalog || busy || !local,
            title: titleFor('offline', local),
            onClick: () => { void switchTo(local) },
          }, h('span', { className: 'dsh-ru-voice-dot', 'data-mode': 'offline', 'aria-hidden': true }), t('offline'))

          const onlineButton = h('button', {
            type: 'button',
            'aria-pressed': onlineActive,
            disabled: !catalog || busy || !cloud,
            title: titleFor('online', cloud),
            onClick: () => { void switchTo(cloud) },
          }, h('span', { className: 'dsh-ru-voice-dot', 'data-mode': 'online', 'aria-hidden': true }), t('online'))

          const microphoneButton = h('button', {
            type: 'button',
            className: 'dsh-ru-voice-mic',
            disabled: !microphoneAvailable,
            title: microphoneAvailable ? t('microphoneTitle') : t('microphoneUnavailable'),
            onClick: openMicrophone,
          }, t('microphone'))

          const error = actionError !== null
            ? h('span', {
              className: 'dsh-ru-voice-error',
              role: 'alert',
              title: `${t('switchError')} ${actionError}`,
              'aria-label': `${t('switchError')} ${actionError}`,
            }, '!')
            : null

          const modeTitle = catalog && selected
            ? titleFor(selected.location === 'host-local' ? 'offline' : 'online', selected)
            : undefined

          return h(React.Fragment, null,
            h('style', null, CSS),
            h('div', { className: 'dsh-ru-voice-controls', title: modeTitle },
              h('div', {
                className: 'dsh-ru-voice-toggle',
                role: 'group',
                'aria-label': t('mode'),
                'aria-busy': busy ? 'true' : undefined,
              }, offlineButton, onlineButton),
              microphoneButton,
              error,
            ),
          )
        }

        scope.slots.inject('conversation.input.right', () => scope.slots.register({
          name: 'conversation.input.right',
          id: 'russian-voice-controls',
          order: 0,
          locale: NS,
        }, VoiceControls))
      })
    }

    return { inject, apply }
  },
})
