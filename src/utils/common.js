// src/utils/common.js
// Shared helpers for both isolated content scripts and page-injected scripts.
;(function (global) {
  if (global.MentariMod && global.MentariMod.__initialized) return

  const DEFAULT_GEMINI_MODEL = 'gemini-helium'
  const MAX_CHAT_HISTORY = 40
  const GEMINI_MODELS = [
    { id: 'gemini-helium', label: 'Helium — Bantuan sehari-hari (Free)' },
    { id: 'gemini-4-neon', label: 'Neon — Analisis lebih dalam (Billing)' },
    { id: 'gemini-4-carbon', label: 'Carbon — Kode & tugas rumit (🔒 Billing)' },
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite (Free · Ringan)' },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Free · Standar)' },
    { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (Free · Stabil)' },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Legacy)' },
    { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite (Legacy · Ringan)' },
    { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash (Legacy)' },
    { id: 'gemini-2.0-flash-lite', label: 'Gemini 2.0 Flash Lite (Legacy · Ringan)' },
  ]

  let lastStorageError = ''

  function hasExtensionStorage() {
    try {
      return (
        typeof chrome !== 'undefined' &&
        Boolean(chrome.runtime?.id) &&
        chrome.storage &&
        chrome.storage.local &&
        typeof chrome.storage.local.get === 'function'
      )
    } catch (e) {
      return false
    }
  }

  function getLastStorageError() {
    return lastStorageError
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
    if (value === null || value === undefined) return '#'
    const str = String(value).trim()
    if (!str) return '#'
    try {
      const parsed = new URL(str, window.location.origin)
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
    const dropContentTags = new Set([
      'SCRIPT',
      'STYLE',
      'NOSCRIPT',
      'TEMPLATE',
      'IFRAME',
      'OBJECT',
      'EMBED',
    ])
    const MAX_DEPTH = 40

    const cleanNode = (node, depth = 0) => {
      if (depth > MAX_DEPTH) return null
      if (node.nodeType === Node.TEXT_NODE) {
        return document.createTextNode(node.textContent || '')
      }
      if (node.nodeType !== Node.ELEMENT_NODE) {
        return null
      }
      if (dropContentTags.has(node.tagName)) {
        return null
      }
      if (!allowedTags.has(node.tagName)) {
        const fragment = document.createDocumentFragment()
        node.childNodes.forEach((child) => {
          const cleaned = cleanNode(child, depth + 1)
          if (cleaned) fragment.appendChild(cleaned)
        })
        return fragment
      }
      const el = document.createElement(node.tagName.toLowerCase())
      if (node.tagName === 'A') {
        const href = node.getAttribute('href')
        if (href && href.trim()) {
          try {
            const parsed = new URL(href.trim(), window.location.origin)
            if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
              el.setAttribute('href', parsed.href)
              el.setAttribute('target', '_blank')
              el.setAttribute('rel', 'noopener noreferrer')
            }
          } catch (e) {}
        }
      }
      node.childNodes.forEach((child) => {
        const cleaned = cleanNode(child, depth + 1)
        if (cleaned) el.appendChild(cleaned)
      })
      return el
    }

    const wrapper = document.createElement('div')
    doc.body.childNodes.forEach((child) => {
      const cleaned = cleanNode(child, 0)
      if (cleaned) wrapper.appendChild(cleaned)
    })
    return wrapper.innerHTML
  }

  function safeDecodeBase64(value) {
    if (!value || typeof value !== 'string') return ''
    try {
      const binary = atob(value)
      if (typeof TextDecoder !== 'undefined') {
        let hasHighByte = false
        for (let i = 0; i < binary.length; i++) {
          if (binary.charCodeAt(i) > 127) {
            hasHighByte = true
            break
          }
        }
        if (hasHighByte) {
          const bytes = new Uint8Array(binary.length)
          for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i)
          }
          try {
            return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
          } catch (e) {
            return binary
          }
        }
      }
      return binary
    } catch (e) {
      return ''
    }
  }

  function safeEncodeBase64(value) {
    if (typeof value !== 'string') return ''
    try {
      return btoa(value)
    } catch (e) {
      try {
        if (typeof TextEncoder !== 'undefined') {
          const bytes = new TextEncoder().encode(value)
          let binary = ''
          for (let i = 0; i < bytes.length; i++) {
            binary += String.fromCharCode(bytes[i])
          }
          return btoa(binary)
        }
      } catch (err) {}
      return ''
    }
  }

  function storageGet(keys) {
    return new Promise((resolve) => {
      if (!hasExtensionStorage()) {
        const out = {}
        try {
          if (keys && typeof keys === 'object' && !Array.isArray(keys)) {
            Object.entries(keys).forEach(([k, def]) => {
              const val = localStorage.getItem(k)
              out[k] = val === null ? def : val
            })
          } else {
            const list = Array.isArray(keys) ? keys : [keys]
            list.forEach((k) => {
              const val = localStorage.getItem(k)
              if (val !== null) out[k] = val
            })
          }
        } catch (e) {}
        resolve(out)
        return
      }
      try {
        chrome.storage.local.get(keys, (res) => {
          if (chrome.runtime?.lastError) {
            resolve({})
            return
          }
          resolve(res || {})
        })
      } catch (e) {
        resolve({})
      }
    })
  }

  function storageSet(items) {
    return new Promise((resolve) => {
      lastStorageError = ''
      if (!hasExtensionStorage()) {
        // Jika context ekstensi sudah invalidated setelah reload, beri tahu user untuk refresh tab
        if (typeof chrome !== 'undefined' && !chrome.runtime?.id) {
          lastStorageError = 'EXTENSION_CONTEXT_INVALIDATED'
          resolve(false)
          return
        }
        try {
          Object.entries(items).forEach(([k, v]) => {
            if (v === undefined || v === null) {
              localStorage.removeItem(k)
            } else {
              localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v))
            }
          })
          resolve(true)
        } catch (e) {
          lastStorageError = String(e?.message || e)
          resolve(false)
        }
        return
      }
      try {
        chrome.storage.local.set(items, () => {
          if (chrome.runtime?.lastError) {
            lastStorageError = chrome.runtime.lastError.message || 'Storage error'
            resolve(false)
            return
          }
          resolve(true)
        })
      } catch (e) {
        lastStorageError = String(e?.message || e)
        resolve(false)
      }
    })
  }

  function storageRemove(keys) {
    return new Promise((resolve) => {
      if (!hasExtensionStorage()) {
        try {
          const list = Array.isArray(keys) ? keys : [keys]
          list.forEach((k) => localStorage.removeItem(k))
          resolve(true)
        } catch (e) {
          resolve(false)
        }
        return
      }
      try {
        chrome.storage.local.remove(keys, () => {
          if (chrome.runtime?.lastError) {
            resolve(false)
            return
          }
          resolve(true)
        })
      } catch (e) {
        resolve(false)
      }
    })
  }

  function validateGeminiModelName(name) {
    const cleaned = String(name || '').trim()
    return /^gemini-[a-zA-Z0-9._-]{2,50}$/.test(cleaned) && !cleaned.includes('..')
      ? cleaned
      : DEFAULT_GEMINI_MODEL
  }

  async function getGeminiApiKey() {
    if (hasExtensionStorage()) {
      const res = await storageGet(['geminiApiKey'])
      if (res.geminiApiKey) {
        return safeDecodeBase64(res.geminiApiKey) || null
      }
      // One-time fallback migration from localStorage (skip corrupt values)
      const legacy = localStorage.getItem('geminiApiKey')
      if (legacy) {
        const decoded = safeDecodeBase64(legacy)
        if (decoded) {
          const saved = await storageSet({ geminiApiKey: legacy })
          if (saved) localStorage.removeItem('geminiApiKey')
          return decoded
        }
        localStorage.removeItem('geminiApiKey')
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
      const saved = await storageSet({ geminiApiKey: encoded })
      if (saved) localStorage.removeItem('geminiApiKey')
      return saved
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
              await storageSet({ gemini_chat_history: parsed.slice(-MAX_CHAT_HISTORY) }).then(
                (saved) => {
                  if (saved) localStorage.removeItem('gemini_chat_history')
                }
              )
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
    const saved = await storageSet({ gemini_chat_history: safeEntries })
    if (saved && hasExtensionStorage()) {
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

  function stripMarkdownSegment(segment) {
    return String(segment ?? '')
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/^\s*[*•]\s+/gm, '')
      .replace(/\*\*([^*\n]+)\*\*/g, '$1')
      .replace(/__([^_\n]+)__/g, '$1')
      .replace(/~~([^~\n]+)~~/g, '$1')
      .replace(/\*([^*\n]+)\*/g, '$1')
      .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?;:]|$)/g, '$1$2')
      .replace(/`([^`\n]+)`/g, '$1')
      .replace(/\*{2,}/g, '')
  }

  function stripMarkdown(text) {
    const source = String(text ?? '').replace(/\r\n?/g, '\n')
    const codeBlockRegex = /```([a-zA-Z0-9_+-]*)[ \t]*\n([\s\S]*?)```|```([^`\n]+)```/g
    let out = ''
    let lastIndex = 0
    let match
    while ((match = codeBlockRegex.exec(source)) !== null) {
      if (match.index > lastIndex) {
        out += stripMarkdownSegment(source.slice(lastIndex, match.index))
      }
      out += match[0]
      lastIndex = codeBlockRegex.lastIndex
    }
    if (lastIndex < source.length) {
      out += stripMarkdownSegment(source.slice(lastIndex))
    }
    return out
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
    const source = String(text ?? '').replace(/\r\n?/g, '\n')
    const codeBlockRegex = /```([a-zA-Z0-9_+-]*)[ \t]*\n([\s\S]*?)```|```([^`\n]+)```/g
    let result = ''
    let lastIndex = 0
    let match

    while ((match = codeBlockRegex.exec(source)) !== null) {
      if (match.index > lastIndex) {
        result += formatInlineMarkdown(source.slice(lastIndex, match.index))
      }
      result = result.replace(/(<br>)+$/, '')
      const isMultiLine = match[2] !== undefined
      const lang = escapeHtml((isMultiLine ? match[1] : '') || 'code')
      const rawCode = isMultiLine ? match[2].replace(/\n$/, '') : match[3].trim()
      const code = escapeHtml(rawCode)
      result += `<div class="mm-code-block"><div class="mm-code-lang">${lang}</div><pre><code>${code}</code></pre></div>`
      lastIndex = codeBlockRegex.lastIndex
    }

    if (lastIndex < source.length) {
      const tail =
        lastIndex > 0
          ? source.slice(lastIndex).replace(/^\n+/, '')
          : source.slice(lastIndex)
      if (tail) {
        result += formatInlineMarkdown(tail)
      }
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
    getLastStorageError,
    validateGeminiModelName,
    getGeminiApiKey,
    setGeminiApiKey,
    getGeminiModel,
    getChatHistory,
    setChatHistory,
    formatGeminiError,
    stripMarkdown,
    renderFormattedText,
    bridge: hasExtensionStorage() ? null : createBridgeClient(),
  }
})(window)
