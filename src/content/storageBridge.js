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
  const BOOLEAN_SETTINGS_KEYS = new Set([
    'gemini_enabled',
    'auto_finish_quiz',
    'custom_bg_enabled',
  ])
  const NOTE_PREFIX = 'catatan_chrome_'
  const MAX_CUSTOM_BG_BYTES = 2 * 1024 * 1024 // 2 MB raw file size (~2.7 MB base64)
  const MAX_CUSTOM_BG_LENGTH = Math.ceil(MAX_CUSTOM_BG_BYTES * 1.4)
  const MAX_NOTE_LENGTH = 50000
  const MAX_IMPORT_BYTES = 4 * 1024 * 1024 // 4 MB total per import batch
  const CUSTOM_BG_REGEX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/
  const GEMINI_MODEL_REGEX = /^gemini-[a-zA-Z0-9._-]{2,50}$/

  function isAllowedKey(key) {
    return (
      typeof key === 'string' &&
      (ALLOWED_SETTINGS_KEYS.has(key) ||
        (key.startsWith(NOTE_PREFIX) && key.length > NOTE_PREFIX.length && key.length <= 300))
    )
  }

  function isValidGeminiModel(val) {
    if (typeof val !== 'string') return false
    const modelStr = val.trim()
    return GEMINI_MODEL_REGEX.test(modelStr) && !modelStr.includes('..')
  }

  function isValidCustomBg(val) {
    return (
      typeof val === 'string' &&
      CUSTOM_BG_REGEX.test(val) &&
      val.length <= MAX_CUSTOM_BG_LENGTH
    )
  }

  function normalizeBooleanString(val) {
    if (val === true || val === 'true') return 'true'
    if (val === false || val === 'false') return 'false'
    return null
  }

  function validateSettingValue(key, val) {
    if (key === 'custom_bg_data') {
      if (val === null || val === '') return { valid: true, value: null }
      if (isValidCustomBg(val)) return { valid: true, value: val }
      return { valid: false, error: 'invalid_image' }
    }
    if (key === 'gemini_model') {
      if (isValidGeminiModel(val)) return { valid: true, value: val.trim() }
      return { valid: false, error: 'invalid_model' }
    }
    if (BOOLEAN_SETTINGS_KEYS.has(key)) {
      const normalized = normalizeBooleanString(val)
      if (normalized !== null) return { valid: true, value: normalized }
      return { valid: false, error: 'invalid_boolean' }
    }
    return { valid: false, error: 'forbidden_key' }
  }

  // One-time migration from page localStorage into chrome.storage.local
  async function migrateFromLocalStorage() {
    try {
      const toSet = {}
      const toRemove = []

      const existing = await new Promise((resolve) => {
        chrome.storage.local.get(null, (res) => {
          if (chrome.runtime?.lastError) {
            console.warn('MentariMod migration read failed:', chrome.runtime.lastError.message)
            resolve(null)
            return
          }
          resolve(res || {})
        })
      })
      if (existing === null) return

      // Migrate API key (remove from page localStorage only after safe copy!)
      const lsKey = localStorage.getItem('geminiApiKey')
      if (lsKey) {
        if (!existing.geminiApiKey) {
          try {
            if (atob(lsKey)) toSet.geminiApiKey = lsKey
          } catch (e) {}
        }
        if (existing.geminiApiKey || toSet.geminiApiKey) {
          toRemove.push('geminiApiKey')
        }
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
        if (existing.gemini_chat_history || toSet.gemini_chat_history) {
          toRemove.push('gemini_chat_history')
        }
      }

      // Migrate validated toggles / model / background
      for (const key of ALLOWED_SETTINGS_KEYS) {
        const val = localStorage.getItem(key)
        if (val === null) continue
        if (existing[key] !== undefined) {
          toRemove.push(key)
          continue
        }
        const validated = validateSettingValue(key, val)
        if (validated.valid && validated.value !== null) {
          toSet[key] = validated.value
          toRemove.push(key)
        }
      }

      // Migrate validated notes (collect keys first before modifying localStorage)
      const lsNoteKeys = []
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (key && key.startsWith(NOTE_PREFIX) && isAllowedKey(key)) {
          lsNoteKeys.push(key)
        }
      }
      for (const key of lsNoteKeys) {
        if (existing[key] !== undefined) {
          toRemove.push(key)
          continue
        }
        const raw = localStorage.getItem(key)
        if (typeof raw === 'string') {
          toSet[key] = { text: raw.slice(0, MAX_NOTE_LENGTH), updatedAt: Date.now() }
          toRemove.push(key)
        }
      }

      let setOk = true
      if (Object.keys(toSet).length > 0) {
        setOk = await new Promise((resolve) => {
          chrome.storage.local.set(toSet, () => {
            if (chrome.runtime?.lastError) {
              console.warn('MentariMod migration write failed:', chrome.runtime.lastError.message)
              resolve(false)
              return
            }
            resolve(true)
          })
        })
      }
      if (setOk) {
        toRemove.forEach((k) => localStorage.removeItem(k))
      }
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
          if (chrome.runtime?.lastError) {
            return reply({ ok: false, error: chrome.runtime.lastError.message })
          }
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
        } else {
          const validated = validateSettingValue(key, value)
          if (!validated.valid) {
            return reply({ ok: false, error: validated.error })
          }
          sanitized = validated.value
        }

        if (sanitized === null) {
          chrome.storage.local.remove([key], () => {
            if (chrome.runtime?.lastError) {
              return reply({ ok: false, error: chrome.runtime.lastError.message })
            }
            reply({ ok: true, key })
          })
        } else {
          chrome.storage.local.set({ [key]: sanitized }, () => {
            if (chrome.runtime?.lastError) {
              return reply({ ok: false, error: chrome.runtime.lastError.message })
            }
            reply({ ok: true, key, value: sanitized })
          })
        }
        return
      }

      if (action === 'REMOVE') {
        if (!isAllowedKey(key)) return reply({ ok: false, error: 'forbidden_key' })
        chrome.storage.local.remove([key], () => {
          if (chrome.runtime?.lastError) {
            return reply({ ok: false, error: chrome.runtime.lastError.message })
          }
          reply({ ok: true, key })
        })
        return
      }

      if (action === 'GET_ALL_NOTES') {
        chrome.storage.local.get(null, (res) => {
          if (chrome.runtime?.lastError) {
            return reply({ ok: false, error: chrome.runtime.lastError.message })
          }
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
        const proto =
          notes && typeof notes === 'object' ? Object.getPrototypeOf(notes) : null
        if (
          !notes ||
          typeof notes !== 'object' ||
          Array.isArray(notes) ||
          (proto !== Object.prototype && proto !== null)
        ) {
          return reply({ ok: false, error: 'invalid_payload' })
        }
        const batch = {}
        const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null
        let count = 0
        let totalBytes = 0
        for (const [k, v] of Object.entries(notes)) {
          if (!isAllowedKey(k) || !k.startsWith(NOTE_PREFIX)) continue
          if (count >= 200) break
          const text =
            typeof v === 'string'
              ? v
              : v && typeof v === 'object' && !Array.isArray(v) && typeof v.text === 'string'
              ? v.text
              : null
          if (text === null) continue
          const slicedText = text.slice(0, MAX_NOTE_LENGTH)
          const entryBytes = encoder
            ? encoder.encode(k + slicedText).length
            : (k.length + slicedText.length) * 2
          if (totalBytes + entryBytes > MAX_IMPORT_BYTES) {
            return reply({ ok: false, error: 'payload_too_large' })
          }
          totalBytes += entryBytes
          const updatedAt =
            typeof v?.updatedAt === 'number' &&
            Number.isFinite(v.updatedAt) &&
            v.updatedAt > 0
              ? v.updatedAt
              : Date.now()
          batch[k] = { text: slicedText, updatedAt }
          count++
        }
        if (count === 0) {
          return reply({ ok: true, count: 0 })
        }
        chrome.storage.local.set(batch, () => {
          if (chrome.runtime?.lastError) {
            return reply({ ok: false, error: chrome.runtime.lastError.message })
          }
          reply({ ok: true, count })
        })
        return
      }

      if (action === 'GET_SETTINGS') {
        const keys = Array.from(ALLOWED_SETTINGS_KEYS)
        chrome.storage.local.get(keys, (res) => {
          if (chrome.runtime?.lastError) {
            return reply({ ok: false, error: chrome.runtime.lastError.message })
          }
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
