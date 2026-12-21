// apiKeyManager.js (runs in isolated content-script world with chrome.storage.local)
let isOpeningApiKeyPopup = false
let activeApiKeyAutoCloseTimer = null

async function isGeminiEnabled() {
  try {
    const res = await window.MentariMod?.storageGet?.(['gemini_enabled'])
    if (res && res.gemini_enabled !== undefined) {
      return String(res.gemini_enabled) === 'true'
    }
    return localStorage.getItem('gemini_enabled') === 'true'
  } catch (e) {
    return false
  }
}

async function initializeApiKeyManager() {
  console.log('API Key Manager initializing...')
  if (!window.MentariMod) return null
  const apiKey = await window.MentariMod.getGeminiApiKey()
  const geminiEnabled = await isGeminiEnabled()

  if (!geminiEnabled) {
    return null
  }

  if (!apiKey) {
    console.log('No API key found, showing popup...')
    setTimeout(() => {
      showApiKeyPopup()
    }, 1000)
    return null
  }

  console.log('API key found, returning...')
  return apiKey
}

// Listen for open request from token.js (page world)
window.addEventListener('mentari-mod:open-api-key', () => {
  showApiKeyPopup()
})

// Fungsi untuk memastikan API Key Manager diinisialisasi saat halaman dimuat
;(function () {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onDOMReady)
  } else {
    onDOMReady()
  }

  function onDOMReady() {
    setTimeout(async () => {
      const apiKey = await initializeApiKeyManager()
      if (apiKey && typeof createChatbotInterface === 'function') {
        Promise.resolve(createChatbotInterface(apiKey)).catch((err) =>
          console.error('Failed to initialize chatbot:', err)
        )
      }
    }, 1500)
  }
})()

function escapeHtmlAttr(value) {
  return window.MentariMod
    ? window.MentariMod.escapeHtml(value)
    : String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
}

function validateApiKey(apiKey) {
  if (!apiKey || typeof apiKey !== 'string') {
    return {
      valid: false,
      message: 'API key tidak boleh kosong',
    }
  }

  const key = apiKey.trim()

  // Langkah 1: Mengecek prefix API key (AIza untuk format lama, AQ untuk format baru)
  const isAiza = key.startsWith('AIza')
  const isAq = key.startsWith('AQ')

  if (!isAiza && !isAq) {
    return {
      valid: false,
      message:
        "Format API key tidak valid. API key harus dimulai dengan 'AQ' atau 'AIza'",
    }
  }

  // Langkah 2: Mengecek karakter format API key menggunakan regex
  // - Format baru (Google Auth Key): diawali AQ diikuti karakter alfanumerik, titik, dash, underscore
  // - Format lama: diawali AIza diikuti karakter alfanumerik, dash, underscore
  const apiKeyRegex = /^(AIza[a-zA-Z0-9_-]{30,}|AQ[a-zA-Z0-9_.-]{23,})$/

  if (!apiKeyRegex.test(key)) {
    return {
      valid: false,
      message:
        'Format API key tidak valid. Pastikan API key sesuai format dari Google AI Studio',
    }
  }

  // Periksa panjang minimal karakter
  if (key.length < 25) {
    return {
      valid: false,
      message: 'API key harus minimal 25 karakter',
    }
  }

  // Periksa mengandung huruf besar
  if (!/[A-Z]/.test(key)) {
    return {
      valid: false,
      message: 'API key harus mengandung minimal 1 huruf besar',
    }
  }

  // Periksa mengandung huruf kecil
  if (!/[a-z]/.test(key)) {
    return {
      valid: false,
      message: 'API key harus mengandung minimal 1 huruf kecil',
    }
  }

  // Periksa mengandung angka
  if (!/[0-9]/.test(key)) {
    return {
      valid: false,
      message: 'API key harus mengandung minimal 1 angka',
    }
  }

  return {
    valid: true,
    message: 'Format API key valid',
  }
}

// Langkah 2: Melakukan request ke Google AI API untuk memverifikasi API key

async function showApiKeyPopup() {
  console.log('Showing API Key popup...')
  if (isOpeningApiKeyPopup || document.getElementById('gemini_apiKeyPopup')) {
    console.log('Popup already exists')
    return
  }

  isOpeningApiKeyPopup = true
  try {
    const hasExistingKey = Boolean(
      window.MentariMod && (await window.MentariMod.getGeminiApiKey())
    )

    if (document.getElementById('gemini_apiKeyPopup')) {
      console.log('Popup already exists')
      return
    }

    const inputPlaceholder = hasExistingKey
      ? 'API key sudah tersimpan — masukkan key baru untuk mengganti'
      : 'Masukkan API key Anda...'
    const existingKeyNotice = hasExistingKey
      ? '<div style="margin-top:6px;color:#4CAF50;font-size:11px;">API key sudah tersimpan. Biarkan kosong jika tidak ingin mengganti.</div>'
      : ''

    const popupHtml = `
    <div id="gemini_apiKeyOverlay" class="gemini_api-key-overlay">
      <div id="gemini_apiKeyPopup" class="gemini_api-key-popup">
        <div class="gemini_popup-header" style="display:flex;justify-content:space-between;align-items:center;">
          <div style="font-weight:500;color:#fff;">Gemini API Key</div>
          <button id="gemini_closeApiKeyPopup" type="button" title="Tutup" aria-label="Tutup" style="background:none;border:none;color:#999;font-size:20px;line-height:1;cursor:pointer;padding:2px 6px;">×</button>
        </div>

        <div class="gemini_popup-content">
          <div style="margin-bottom:15px;color:#999;font-size:13px;line-height:1.4;">
            Masukkan API key dari Google AI Studio untuk menggunakan Gemini Assistant.
          </div>

          <div class="gemini_tutorial-section">
            <div style="color:#4CAF50;font-weight:500;margin-bottom:8px;font-size:13px;">Tutorial Mendapatkan API Key:</div>
            <ol style="margin:0;padding-left:20px;color:#999;font-size:12px;line-height:1.6;">
              <li>Kunjungi <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" style="color:#4CAF50;text-decoration:none;">Google AI Studio</a></li>
              <li>Login dengan akun Google Anda</li>
              <li>Klik <strong>"Create API Key"</strong></li>
              <li>Copy API key yang diberikan</li>
              <li>Paste API key tersebut di form di bawah ini</li>
            </ol>
          </div>

          <div class="gemini_input-section">
            <div style="position:relative;width:100%;">
              <input type="password" id="gemini_apiKeyInput" placeholder="${escapeHtmlAttr(inputPlaceholder)}" value="" autocomplete="off" style="width:100%;padding:8px 12px;background:#2a2a2a;border:1px solid #333;border-radius:4px;color:#fff;font-size:13px;transition:all 0.2s;">
              <button id="gemini_toggleApiKeyVisibility" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:none;color:#999;cursor:pointer;padding:4px;transition:color 0.2s;">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                  <circle cx="12" cy="12" r="3"></circle>
                </svg>
              </button>
            </div>
            ${existingKeyNotice}
          </div>

          <div id="gemini_validationMessage" class="gemini_validation-message"></div>

          <div style="margin-top:15px;display:flex;justify-content:space-between;align-items:center;">
            <div style="color:#999;font-size:12px;">API key disimpan di chrome.storage.local (terisolasi dari halaman web).</div>
            <button id="gemini_saveApiKeyButton" style="background:#4CAF50;color:#fff;border:none;border-radius:4px;padding:8px 16px;font-size:13px;font-weight:500;cursor:pointer;transition:background 0.2s;">Simpan</button>
          </div>
        </div>
      </div>
    </div>
  `

    const popupElement = document.createElement('div')
    popupElement.innerHTML = popupHtml

    if (document.body) {
      document.body.appendChild(popupElement)
      console.log('Popup element appended to body')
      addApiKeyPopupStyles()
      setupApiKeyPopupEventListeners()
    } else {
      console.error('Document body not found!')
    }
  } finally {
    isOpeningApiKeyPopup = false
  }
}

async function verifyApiKeyWithGoogle(apiKey) {
  const key = apiKey.trim()
  const baseUrl = 'https://generativelanguage.googleapis.com/v1beta/models'

  const attemptVerify = async (url, headers = {}) => {
    const response = await fetch(url, { headers })
    if (response.ok) {
      return { valid: true, message: 'API key valid dan aktif' }
    }
    const errorData = await response.json().catch(() => ({}))
    return {
      valid: false,
      status: response.status,
      message: `API key tidak valid atau expired: ${
        errorData.error?.message || response.statusText || 'Unknown error'
      }`,
    }
  }

  let firstErr = null
  try {
    const res = await attemptVerify(baseUrl, { 'x-goog-api-key': key })
    if (res.valid) return res
    firstErr = res
  } catch (error) {
    firstErr = {
      valid: false,
      networkError: true,
      message: `Tidak dapat memverifikasi API key: ${error.message}`,
    }
  }

  // Fallback: beberapa browser/key membutuhkan parameter ?key= saat preflight header gagal
  try {
    const fallbackRes = await attemptVerify(
      `${baseUrl}?key=${encodeURIComponent(key)}`
    )
    return fallbackRes
  } catch (error) {
    return {
      valid: false,
      networkError: true,
      message:
        firstErr?.message || `Tidak dapat memverifikasi API key: ${error.message}`,
    }
  }
}

function setupApiKeyPopupEventListeners() {
  // Get elements
  const saveButton = document.getElementById('gemini_saveApiKeyButton')
  const apiKeyInput = document.getElementById('gemini_apiKeyInput')
  const toggleVisibilityButton = document.getElementById(
    'gemini_toggleApiKeyVisibility'
  )
  const closeButton = document.getElementById('gemini_closeApiKeyPopup')
  const overlayEl = document.getElementById('gemini_apiKeyOverlay')
  const validationMessageElement = document.getElementById(
    'gemini_validationMessage'
  )

  let validationHideTimer = null

  const closePopup = () => {
    if (activeApiKeyAutoCloseTimer !== null) {
      clearTimeout(activeApiKeyAutoCloseTimer)
      activeApiKeyAutoCloseTimer = null
    }
    if (validationHideTimer !== null) {
      clearTimeout(validationHideTimer)
      validationHideTimer = null
    }
    if (overlayEl) {
      const wrapper = overlayEl.parentElement
      if (wrapper && wrapper.childElementCount === 1) {
        wrapper.remove()
      } else {
        overlayEl.remove()
      }
    }
    document.removeEventListener('keydown', onEscClose)
  }

  const onEscClose = (e) => {
    if (e.key === 'Escape') closePopup()
  }

  if (closeButton) {
    closeButton.addEventListener('click', closePopup)
  }

  if (overlayEl) {
    overlayEl.addEventListener('click', (e) => {
      if (e.target === overlayEl) closePopup()
    })
  }

  document.addEventListener('keydown', onEscClose)

  // Tambahkan styling untuk tampilan pesan validasi yang lebih profesional
  if (validationMessageElement) {
    validationMessageElement.style.padding = '10px 15px'
    validationMessageElement.style.borderRadius = '2px'
    validationMessageElement.style.margin = '10px 0'
    validationMessageElement.style.fontSize = '12px'
    validationMessageElement.style.fontWeight = '500'
    validationMessageElement.style.display = 'none'
    validationMessageElement.style.transition = 'all 0.3s ease'
  }

  // Toggle API key visibility
  if (toggleVisibilityButton) {
    toggleVisibilityButton.addEventListener('click', function () {
      const input = document.getElementById('gemini_apiKeyInput')
      if (!input) return
      if (input.type === 'password') {
        input.type = 'text'
        toggleVisibilityButton.innerHTML = '<i class="fas fa-eye-slash"></i>'
      } else {
        input.type = 'password'
        toggleVisibilityButton.innerHTML = '<i class="fas fa-eye"></i>'
      }
    })
  }

  // Save API key
  if (saveButton && apiKeyInput) {
    saveButton.addEventListener('click', async function () {
      saveButton.disabled = true
      saveButton.innerHTML =
        '<i class="fas fa-spinner fa-spin"></i> Verifikasi...'

      const apiKey = apiKeyInput.value.trim()

      // Tampilkan pesan validasi dengan animasi
      showValidationMessage('Memverifikasi API key...', 'info')

      // Validasi format API key
      const formatValidation = validateApiKey(apiKey)
      if (!formatValidation.valid) {
        showValidationMessage(formatValidation.message, 'error')
        resetSaveButton()
        return
      }

      // Verifikasi API key dengan Google AI API
      const apiValidation = await verifyApiKeyWithGoogle(apiKey)
      const canSaveDespiteNetwork =
        !apiValidation.valid && Boolean(apiValidation.networkError)

      if (apiValidation.valid || canSaveDespiteNetwork) {
        // Cek apakah context ekstensi masih valid (belum di-reload tanpa F5)
        if (typeof chrome !== 'undefined' && !chrome.runtime?.id) {
          showValidationMessage(
            'Ekstensi baru di-reload. Silakan refresh (F5) halaman Mentari dulu, lalu simpan ulang API key.',
            'error'
          )
          resetSaveButton()
          return
        }

        // Save API key to chrome.storage.local (isolated from web page scripts)
        let saved = window.MentariMod
          ? await window.MentariMod.setGeminiApiKey(apiKey)
          : false
        let reason = window.MentariMod?.getLastStorageError?.() || ''

        if (!saved && typeof chrome !== 'undefined' && chrome.storage?.local && chrome.runtime?.id) {
          const encoded = btoa(apiKey)
          saved = await new Promise((resolve) => {
            try {
              chrome.storage.local.set({ geminiApiKey: encoded }, () => {
                if (chrome.runtime?.lastError) {
                  reason = chrome.runtime.lastError.message || reason
                  resolve(false)
                } else {
                  resolve(true)
                }
              })
            } catch (err) {
              reason = String(err?.message || err)
              resolve(false)
            }
          })
        }

        if (!saved) {
          if (reason === 'EXTENSION_CONTEXT_INVALIDATED') {
            showValidationMessage(
              'Ekstensi baru di-reload. Silakan refresh (F5) halaman Mentari dulu, lalu simpan ulang API key.',
              'error'
            )
          } else {
            showValidationMessage(
              reason
                ? `Gagal menyimpan API key: ${reason}`
                : 'Gagal menyimpan API key. Coba refresh (F5) halaman Mentari.',
              'error'
            )
          }
          resetSaveButton()
          return
        }

        showValidationMessage(
          canSaveDespiteNetwork
            ? 'API key disimpan (verifikasi online dilewati karena jaringan/CORS).'
            : apiValidation.message,
          canSaveDespiteNetwork ? 'info' : 'success'
        )

        // Tampilkan pesan sukses dan tutup popup setelah 2 detik
        if (activeApiKeyAutoCloseTimer !== null) {
          clearTimeout(activeApiKeyAutoCloseTimer)
        }
        activeApiKeyAutoCloseTimer = setTimeout(() => {
          closePopup()

          // Reinitialize chatbot with new API key
          loadChatbotWithApiKey(apiKey)
        }, 2000)
      } else {
        showValidationMessage(apiValidation.message, 'error')
        resetSaveButton()
      }
    })

    // Validasi real-time format saat input berubah
    apiKeyInput.addEventListener('input', function () {
      const apiKey = apiKeyInput.value.trim()

      if (apiKey.length === 0) {
        hideValidationMessage()
        return
      }

      const formatValidation = validateApiKey(apiKey)

      if (formatValidation.valid) {
        showValidationMessage(
          formatValidation.message +
            ' (akan diverifikasi saat tombol Simpan ditekan)',
          'info'
        )
      } else {
        showValidationMessage(formatValidation.message, 'error')
      }
    })
  }

  // Fungsi untuk menampilkan pesan validasi dengan styling yang lebih profesional
  function showValidationMessage(message, type) {
    if (!validationMessageElement) return

    if (validationHideTimer !== null) {
      clearTimeout(validationHideTimer)
      validationHideTimer = null
    }

    validationMessageElement.style.display = 'block'
    validationMessageElement.style.opacity = '0'

    // Set warna dan ikon berdasarkan tipe pesan
    const safeMessage = escapeHtmlAttr(message)
    switch (type) {
      case 'success':
        validationMessageElement.style.backgroundColor = '#e6f7e6'
        validationMessageElement.style.color = '#2e7d32'
        validationMessageElement.style.border = '1px solid #b4e6b4'
        validationMessageElement.innerHTML =
          '<i class="fas fa-check-circle"></i> ' + safeMessage
        break
      case 'error':
        validationMessageElement.style.backgroundColor = '#fdeded'
        validationMessageElement.style.color = '#d32f2f'
        validationMessageElement.style.border = '1px solid #f5c6cb'
        validationMessageElement.innerHTML =
          '<i class="fas fa-exclamation-circle"></i> ' + safeMessage
        break
      case 'info':
      default:
        validationMessageElement.style.backgroundColor = '#e6f0fd'
        validationMessageElement.style.color = '#1565c0'
        validationMessageElement.style.border = '1px solid #b3d7ff'
        validationMessageElement.innerHTML =
          '<i class="fas fa-info-circle"></i> ' + safeMessage
        break
    }

    // Animasi fade in
    setTimeout(() => {
      validationMessageElement.style.opacity = '1'
    }, 10)
  }

  // Fungsi untuk menyembunyikan pesan validasi
  function hideValidationMessage() {
    if (!validationMessageElement) return
    if (validationHideTimer !== null) {
      clearTimeout(validationHideTimer)
    }
    validationMessageElement.style.opacity = '0'
    validationHideTimer = setTimeout(() => {
      validationHideTimer = null
      validationMessageElement.style.display = 'none'
    }, 300)
  }

  // Reset tombol simpan ke kondisi awal
  function resetSaveButton() {
    if (!saveButton) return
    saveButton.disabled = false
    saveButton.innerHTML = 'Simpan'
  }
}

function addApiKeyPopupStyles() {
  if (document.getElementById('gemini-api-key-popup-styles')) return
  const styleElement = document.createElement('style')
  styleElement.id = 'gemini-api-key-popup-styles'
  styleElement.textContent = `
    .gemini_api-key-overlay {
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      background: rgba(0, 0, 0, 0.7);
      display: flex;
      justify-content: center;
      align-items: center;
      z-index: 1000000;
    }

    .gemini_api-key-popup {
      position: fixed;
      z-index: 10000;
      min-width: 300px;
      max-width: 400px;
      width: auto;
      top: 20px;
      right: 20px;
      background: #1e1e1e;
      color: #fff;
      border-radius: 8px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.5);
      font-family: system-ui;
      font-size: 13px;
      border: 1px solid #333;
      overflow: hidden;
      animation: gemini_fadeIn 0.2s ease-out;
    }

    @keyframes gemini_fadeIn {
      from { opacity: 0; transform: translateY(-10px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .gemini_popup-header {
      padding: 10px 14px;
      background: #2a2a2a;
      border-bottom: 1px solid #333;
    }

    .gemini_popup-content {
      padding: 15px;
    }

    .gemini_tutorial-section {
      background: #2a2a2a;
      border-radius: 4px;
      padding: 12px;
      margin: 15px 0;
      border: 1px solid #333;
    }

    .gemini_input-section {
      margin: 15px 0;
    }

    .gemini_input-section input:focus {
      outline: none;
      border-color: #4CAF50;
    }

    .gemini_input-section button:hover {
      color: #fff;
    }

    .gemini_validation-message {
      margin: 10px 0;
      padding: 8px 12px;
      border-radius: 4px;
      font-size: 12px;
      display: none;
      transition: all 0.3s ease;
    }

    .gemini_validation-message.success {
      background: rgba(76, 175, 80, 0.1);
      border: 1px solid rgba(76, 175, 80, 0.2);
      color: #4CAF50;
    }

    .gemini_validation-message.error {
      background: rgba(244, 67, 54, 0.1);
      border: 1px solid rgba(244, 67, 54, 0.2);
      color: #f44336;
    }

    .gemini_validation-message.info {
      background: rgba(33, 150, 243, 0.1);
      border: 1px solid rgba(33, 150, 243, 0.2);
      color: #2196f3;
    }

    #gemini_saveApiKeyButton:hover {
      background: #45a049;
    }

    .gemini_tutorial-section a:hover {
      text-decoration: underline;
    }
  `

  document.head.appendChild(styleElement)
}

async function loadChatbotWithApiKey(apiKey) {
  // Check if chatbot exists and remove if needed
  const existingChatbot = document.getElementById('geminiChatbot')
  if (existingChatbot) {
    const parentElement = existingChatbot.parentElement
    if (parentElement) {
      parentElement.remove()
    }
  }

  const enabled = await isGeminiEnabled()
  if (!enabled) return

  // Call the original chatbot initialization function with the new API key
  if (typeof createChatbotInterface === 'function') {
    try {
      await createChatbotInterface(apiKey)
      const toggleBtn = document.getElementById('geminiChatbotToggle')
      if (toggleBtn) {
        toggleBtn.style.display = 'flex'
      }
    } catch (err) {
      console.error('Failed to reload chatbot with API key:', err)
    }
  }
}

// Function to get API key whenever needed in the application
async function getGeminiApiKey() {
  return window.MentariMod ? await window.MentariMod.getGeminiApiKey() : null
}
