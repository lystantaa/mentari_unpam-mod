// src/utils/common.js
// Shared helpers for both isolated content scripts and page-injected scripts.
;(function (global) {
  if (global.MentariMod && global.MentariMod.__initialized) return

  const DEFAULT_GEMINI_MODEL = 'gemini-2.0-flash'
  const MAX_CHAT_HISTORY = 40
  const GEMINI_MODELS = [
    { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash (Cepat & Stabil)' },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Terbaru)' },
    { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite (Hemat)' },
    { id: 'gemini-2.0-flash-lite', label: 'Gemini 2.0 Flash Lite (Ringan)' },
  ]

  function hasExtensionStorage() {
    try {
      return (
        typeof chrome !== 'undefined' &&
        chrome.storage &&
        chrome.storage.local &&
        typeof chrome.storage.local.get === 'function'
      )
    } catch (e) {
      return false
    }
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
  }

  function safeUrl(value) {
    try {
      const parsed = new URL(String(value ?? ''), window.location.origin)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return escapeHtml(parsed.href)
      }
    } catch (e) {}
    return '#'
  }

  function sanitizeHtml(rawHtml) {
    if (!rawHtml) return ''
    const parser = new DOMParser()
    const doc = parser.parseFromString(String(rawHtml), 'text/html')
    const allowedTags = new Set([
      'P',
      'BR',
      'B',
      'STRONG',
      'I',
      'EM',
      'U',
      'UL',
      'OL',
      'LI',
      'CODE',
      'PRE',
      'BLOCKQUOTE',
      'H1',
      'H2',
      'H3',
      'H4',
      'H5',
      'H6',
      'SPAN',
      'DIV',
      'A',
    ])

    const cleanNode = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        return document.createTextNode(node.textContent || '')
      }
      if (node.nodeType !== Node.ELEMENT_NODE) {
        return null
      }
      if (!allowedTags.has(node.tagName)) {
        const fragment = document.createDocumentFragment()
        node.childNodes.forEach((child) => {
          const cleaned = cleanNode(child)
          if (cleaned) fragment.appendChild(cleaned)
        })
        return fragment
      }
      const el = document.createElement(node.tagName.toLowerCase())
      if (node.tagName === 'A') {
        const href = node.getAttribute('href')
        if (href) {
          try {
            const parsed = new URL(href, window.location.origin)
            if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
              el.setAttribute('href', parsed.href)
              el.setAttribute('target', '_blank')
              el.setAttribute('rel', 'noopener noreferrer')
            }
          } catch (e) {}
        }
      }
      node.childNodes.forEach((child) => {
        const cleaned = cleanNode(child)
        if (cleaned) el.appendChild(cleaned)
      })
      return el
    }

    const wrapper = document.createElement('div')
    doc.body.childNodes.forEach((child) => {
      const cleaned = cleanNode(child)
      if (cleaned) wrapper.appendChild(cleaned)
    })
    return wrapper.innerHTML
  }

  function safeDecodeBase64(value) {
    if (!value || typeof value !== 'string') return ''
    try {
      return atob(value)
    } catch (e) {
      return ''
    }
  }

  function safeEncodeBase64(value) {
    if (typeof value !== 'string') return ''
    try {
      return btoa(value)
    } catch (e) {
      return ''
    }
  }

  function storageGet(keys) {
    return new Promise((resolve) => {
      if (!hasExtensionStorage()) {
        const out = {}
        const list = Array.isArray(keys) ? keys : [keys]
        list.forEach((k) => {
          out[k] = localStorage.getItem(k)
        })
        resolve(out)
        return
      }
      try {
        chrome.storage.local.get(keys, (res) => resolve(res || {}))
      } catch (e) {
        resolve({})
      }
    })
  }

  function storageSet(items) {
    return new Promise((resolve) => {
      if (!hasExtensionStorage()) {
        try {
          Object.entries(items).forEach(([k, v]) => {
            if (v === undefined || v === null) {
              localStorage.removeItem(k)
            } else {
              localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v))
            }
          })
        } catch (e) {}
        resolve(true)
        return
      }
      try {
        chrome.storage.local.set(items, () => resolve(true))
      } catch (e) {
        resolve(false)
      }
    })
  }

  function storageRemove(keys) {
    return new Promise((resolve) => {
      if (!hasExtensionStorage()) {
        const list = Array.isArray(keys) ? keys : [keys]
        list.forEach((k) => localStorage.removeItem(k))
        resolve(true)
        return
      }
      try {
        chrome.storage.local.remove(keys, () => resolve(true))
      } catch (e) {
        resolve(false)
      }
    })
  }

  function validateGeminiModelName(name) {
    const cleaned = String(name || '').trim()
    return /^gemini-[a-zA-Z0-9._-]{2,50}$/.test(cleaned)
      ? cleaned
      : DEFAULT_GEMINI_MODEL
  }

  async function getGeminiApiKey() {
    if (hasExtensionStorage()) {
      const res = await storageGet(['geminiApiKey'])
      if (res.geminiApiKey) {
        return safeDecodeBase64(res.geminiApiKey) || null
      }
      // One-time fallback migration from localStorage
      const legacy = localStorage.getItem('geminiApiKey')
      if (legacy) {
        await storageSet({ geminiApiKey: legacy })
        localStorage.removeItem('geminiApiKey')
        return safeDecodeBase64(legacy) || null
      }
      return null
    }
    const stored = localStorage.getItem('geminiApiKey')
    return stored ? safeDecodeBase64(stored) || null : null
  }

  async function setGeminiApiKey(rawKey) {
    const encoded = safeEncodeBase64(String(rawKey || '').trim())
    if (!encoded) return false
    if (hasExtensionStorage()) {
      await storageSet({ geminiApiKey: encoded })
      localStorage.removeItem('geminiApiKey')
      return true
    }
    localStorage.setItem('geminiApiKey', encoded)
    return true
  }

  async function getGeminiModel() {
    const res = await storageGet(['gemini_model'])
    const raw = res.gemini_model || localStorage.getItem('gemini_model')
    return validateGeminiModelName(raw || DEFAULT_GEMINI_MODEL)
  }

  async function getChatHistory() {
    let raw = null
    if (hasExtensionStorage()) {
      const res = await storageGet(['gemini_chat_history'])
      raw = res.gemini_chat_history
      if (!raw) {
        const legacy = localStorage.getItem('gemini_chat_history')
        if (legacy) {
          try {
            const parsed = JSON.parse(legacy)
            if (Array.isArray(parsed)) {
              raw = parsed
              await storageSet({ gemini_chat_history: parsed.slice(-MAX_CHAT_HISTORY) })
              localStorage.removeItem('gemini_chat_history')
            }
          } catch (e) {
            localStorage.removeItem('gemini_chat_history')
          }
        }
      }
    } else {
      const ls = localStorage.getItem('gemini_chat_history')
      if (ls) {
        try {
          raw = JSON.parse(ls)
        } catch (e) {
          localStorage.removeItem('gemini_chat_history')
          raw = []
        }
      }
    }

    if (!Array.isArray(raw)) return []
    return raw
      .filter(
        (entry) =>
          entry &&
          (entry.sender === 'user' || entry.sender === 'bot') &&
          typeof entry.text === 'string'
      )
      .slice(-MAX_CHAT_HISTORY)
  }

  async function setChatHistory(entries) {
    const safeEntries = Array.isArray(entries)
      ? entries
          .filter(
            (e) =>
              e &&
              (e.sender === 'user' || e.sender === 'bot') &&
              typeof e.text === 'string'
          )
          .slice(-MAX_CHAT_HISTORY)
      : []
    await storageSet({ gemini_chat_history: safeEntries })
    if (hasExtensionStorage()) {
      localStorage.removeItem('gemini_chat_history')
    }
    return safeEntries
  }

  function formatGeminiError(status, errorData) {
    const detail = errorData?.error?.message || ''
    if (status === 429) {
      return `Kuota Gemini API habis atau terlalu banyak permintaan (429). Tunggu sebentar atau ganti model di tab Setting.${
        detail ? ` (${detail})` : ''
      }`
    }
    if (status === 401 || status === 403) {
      return `API Key tidak valid atau ditolak (HTTP ${status}). Periksa kembali key di Google AI Studio atau tekan Update API Key.${
        detail ? ` (${detail})` : ''
      }`
    }
    if (status === 404) {
      return `Model Gemini tidak ditemukan atau sudah tidak tersedia (404). Pilih model lain di tab Setting.${
        detail ? ` (${detail})` : ''
      }`
    }
    if (status >= 500) {
      return `Server Google Gemini sedang gangguan (HTTP ${status}). Coba beberapa saat lagi.`
    }
    return detail
      ? `API error (${status}): ${detail}`
      : `Gagal menghubungi Gemini API (HTTP ${status || 'unknown'}).`
  }

  function formatInlineMarkdown(rawText) {
    const escaped = escapeHtml(rawText)
    // Safe inline code segments
    const withCode = escaped.replace(
      /`([^`\n]+)`/g,
      '<code class="mm-inline-code">$1</code>'
    )
    const lines = withCode.split('\n')
    let html = ''
    let inList = false
    for (const line of lines) {
      if (/^[-*•]\s+/.test(line.trim())) {
        if (!inList) {
          html += '<ul style="padding-left:18px;margin:4px 0;">'
          inList = true
        }
        html += `<li>${line.trim().replace(/^[-*•]\s+/, '')}</li>`
      } else {
        if (inList) {
          html += '</ul>'
          inList = false
        }
        html += `${line}<br>`
      }
    }
    if (inList) html += '</ul>'
    return html.replace(/(<br>)+$/, '')
  }

  function renderFormattedText(text) {
    const source = String(text ?? '')
    const codeBlockRegex = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g
    let result = ''
    let lastIndex = 0
    let match

    while ((match = codeBlockRegex.exec(source)) !== null) {
      if (match.index > lastIndex) {
        result += formatInlineMarkdown(source.slice(lastIndex, match.index))
      }
      const lang = escapeHtml(match[1] || 'code')
      const code = escapeHtml(match[2].replace(/\n$/, ''))
      result += `<div class="mm-code-block"><div class="mm-code-lang">${lang}</div><pre><code>${code}</code></pre></div>`
      lastIndex = codeBlockRegex.lastIndex
    }

    if (lastIndex < source.length) {
      result += formatInlineMarkdown(source.slice(lastIndex))
    }

    return result
  }

  function createBridgeClient() {
    let counter = 0
    const pending = new Map()

    window.addEventListener('message', (event) => {
      if (
        event.source !== window ||
        event.origin !== window.location.origin ||
        !event.data ||
        event.data.__mentariModBridge !== 'response'
      ) {
        return
      }
      const entry = pending.get(event.data.reqId)
      if (!entry) return
      pending.delete(event.data.reqId)
      entry.resolve(event.data)
    })

    return function sendBridge(action, payload = {}) {
      return new Promise((resolve) => {
        const reqId = `mm_${Date.now()}_${++counter}`
        const timer = setTimeout(() => {
          pending.delete(reqId)
          resolve({ ok: false, error: 'timeout' })
        }, 3000)
        pending.set(reqId, {
          resolve: (data) => {
            clearTimeout(timer)
            resolve(data)
          },
        })
        window.postMessage(
          {
            __mentariModBridge: 'request',
            reqId,
            action,
            ...payload,
          },
          window.location.origin
        )
      })
    }
  }

  global.MentariMod = {
    __initialized: true,
    DEFAULT_GEMINI_MODEL,
    GEMINI_MODELS,
    MAX_CHAT_HISTORY,
    hasExtensionStorage,
    escapeHtml,
    safeUrl,
    sanitizeHtml,
    safeDecodeBase64,
    safeEncodeBase64,
    storageGet,
    storageSet,
    storageRemove,
    validateGeminiModelName,
    getGeminiApiKey,
    setGeminiApiKey,
    getGeminiModel,
    getChatHistory,
    setChatHistory,
    formatGeminiError,
    renderFormattedText,
    bridge: hasExtensionStorage() ? null : createBridgeClient(),
  }
})(window)
