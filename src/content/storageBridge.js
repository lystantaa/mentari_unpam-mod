// src/content/storageBridge.js
// Runs ONLY in the isolated content-script world with chrome.storage.local access.
// Strict origin check + key allowlist. Never exposes geminiApiKey or chat history to page scripts.
;(function () {
  const ALLOWED_SETTINGS_KEYS = new Set([
    'gemini_model',
    'gemini_enabled',
    'auto_finish_quiz',
    'custom_bg_enabled',
    'custom_bg_data',
  ])
  const NOTE_PREFIX = 'catatan_chrome_'
  const MAX_CUSTOM_BG_BYTES = 2 * 1024 * 1024 // 2 MB raw file size (~2.7 MB base64)
  const MAX_NOTE_LENGTH = 50000

  function isAllowedKey(key) {
    return (
      typeof key === 'string' &&
      (ALLOWED_SETTINGS_KEYS.has(key) ||
        (key.startsWith(NOTE_PREFIX) && key.length > NOTE_PREFIX.length && key.length <= 300))
    )
  }

  // One-time migration from page localStorage into chrome.storage.local
  async function migrateFromLocalStorage() {
    try {
      const toSet = {}
      const toRemove = []

      const existing = await new Promise((resolve) =>
        chrome.storage.local.get(null, (res) => resolve(res || {}))
      )

      // Migrate API key (remove from page localStorage once safely copied!)
      const lsKey = localStorage.getItem('geminiApiKey')
      if (lsKey) {
        if (!existing.geminiApiKey) toSet.geminiApiKey = lsKey
        toRemove.push('geminiApiKey')
      }

      // Migrate chat history JSON
      const lsHistory = localStorage.getItem('gemini_chat_history')
      if (lsHistory) {
        if (!existing.gemini_chat_history) {
          try {
            const parsed = JSON.parse(lsHistory)
            if (Array.isArray(parsed)) {
              toSet.gemini_chat_history = parsed.slice(-40)
            }
          } catch (e) {}
        }
        toRemove.push('gemini_chat_history')
      }

      // Migrate toggles / model
      for (const key of ALLOWED_SETTINGS_KEYS) {
        const val = localStorage.getItem(key)
        if (val !== null && existing[key] === undefined) {
          toSet[key] = val
        }
      }

      // Migrate notes
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (key && key.startsWith(NOTE_PREFIX) && existing[key] === undefined) {
          const raw = localStorage.getItem(key)
          if (typeof raw === 'string') {
            toSet[key] = { text: raw.slice(0, MAX_NOTE_LENGTH), updatedAt: Date.now() }
          }
        }
      }

      if (Object.keys(toSet).length > 0) {
        await new Promise((resolve) =>
          chrome.storage.local.set(toSet, () => resolve(true))
        )
      }
      toRemove.forEach((k) => localStorage.removeItem(k))
    } catch (e) {
      console.warn('MentariMod migration skipped:', e)
    }
  }

  migrateFromLocalStorage()

  window.addEventListener('message', async (event) => {
    if (
      event.source !== window ||
      event.origin !== window.location.origin ||
      !event.data ||
      event.data.__mentariModBridge !== 'request' ||
      typeof event.data.reqId !== 'string'
    ) {
      return
    }

    const { reqId, action, key, value, notes } = event.data
    const reply = (payload) => {
      window.postMessage(
        {
          __mentariModBridge: 'response',
          reqId,
          ...payload,
        },
        window.location.origin
      )
    }

    try {
      if (action === 'GET') {
        if (!isAllowedKey(key)) return reply({ ok: false, error: 'forbidden_key' })
        chrome.storage.local.get([key], (res) => {
          reply({ ok: true, key, value: res ? res[key] : undefined })
        })
        return
      }

      if (action === 'SET') {
        if (!isAllowedKey(key)) return reply({ ok: false, error: 'forbidden_key' })
        let sanitized = value
        if (key.startsWith(NOTE_PREFIX)) {
          const text =
            typeof value === 'string'
              ? value
              : typeof value?.text === 'string'
              ? value.text
              : ''
          sanitized = {
            text: text.slice(0, MAX_NOTE_LENGTH),
            updatedAt: Date.now(),
          }
        } else if (key === 'custom_bg_data') {
          if (value === null || value === '') {
            sanitized = null
          } else if (
            typeof value === 'string' &&
            /^data:image\/(png|jpeg|jpg|webp|gif);base64,/.test(value) &&
            value.length <= Math.ceil(MAX_CUSTOM_BG_BYTES * 1.4)
          ) {
            sanitized = value
          } else {
            return reply({ ok: false, error: 'invalid_image' })
          }
        } else if (key === 'gemini_model') {
          const modelStr = String(value || '').trim()
          if (!/^gemini-[a-zA-Z0-9._-]{2,50}$/.test(modelStr)) {
            return reply({ ok: false, error: 'invalid_model' })
          }
          sanitized = modelStr
        } else {
          sanitized = String(value)
        }

        if (sanitized === null) {
          chrome.storage.local.remove([key], () => reply({ ok: true, key }))
        } else {
          chrome.storage.local.set({ [key]: sanitized }, () => {
            reply({ ok: true, key, value: sanitized })
          })
        }
        return
      }

      if (action === 'REMOVE') {
        if (!isAllowedKey(key)) return reply({ ok: false, error: 'forbidden_key' })
        chrome.storage.local.remove([key], () => reply({ ok: true, key }))
        return
      }

      if (action === 'GET_ALL_NOTES') {
        chrome.storage.local.get(null, (res) => {
          const allNotes = {}
          Object.entries(res || {}).forEach(([k, v]) => {
            if (k.startsWith(NOTE_PREFIX)) {
              if (typeof v === 'string') {
                allNotes[k] = { text: v, updatedAt: null }
              } else if (v && typeof v.text === 'string') {
                allNotes[k] = { text: v.text, updatedAt: v.updatedAt || null }
              }
            }
          })
          reply({ ok: true, notes: allNotes })
        })
        return
      }

      if (action === 'IMPORT_NOTES') {
        if (!notes || typeof notes !== 'object') {
          return reply({ ok: false, error: 'invalid_payload' })
        }
        const batch = {}
        let count = 0
        Object.entries(notes).forEach(([k, v]) => {
          if (!isAllowedKey(k) || !k.startsWith(NOTE_PREFIX)) return
          if (count >= 200) return
          const text =
            typeof v === 'string'
              ? v
              : typeof v?.text === 'string'
              ? v.text
              : null
          if (text === null) return
          const updatedAt =
            typeof v?.updatedAt === 'number' ? v.updatedAt : Date.now()
          batch[k] = { text: text.slice(0, MAX_NOTE_LENGTH), updatedAt }
          count++
        })
        chrome.storage.local.set(batch, () => {
          reply({ ok: true, count })
        })
        return
      }

      if (action === 'GET_SETTINGS') {
        const keys = Array.from(ALLOWED_SETTINGS_KEYS)
        chrome.storage.local.get(keys, (res) => {
          reply({ ok: true, settings: res || {} })
        })
        return
      }

      reply({ ok: false, error: 'unknown_action' })
    } catch (e) {
      reply({ ok: false, error: String(e?.message || e) })
    }
  })

  // Notify isolated scripts (gemini.js) whenever settings change in chrome.storage.local
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return
    if (changes.gemini_enabled) {
      const enabled = String(changes.gemini_enabled.newValue) === 'true'
      window.dispatchEvent(
        new CustomEvent('mentari-mod:gemini-enabled-changed', {
          detail: { enabled },
        })
      )
    }
  })
})()
