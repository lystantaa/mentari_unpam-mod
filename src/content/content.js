if (window.location.pathname.startsWith('/login')) {
  console.log('Ekstensi tidak aktif di halaman login.')
} else {
  ;(function () {
    console.log('Ekstensi berjalan di mentari.unpam.ac.id')

    let button = document.createElement('button')
    button.innerText = 'Start Tracking'
    button.id = 'runTokenButton'
    button.style.position = 'fixed'
    button.style.display = 'none'
    button.style.bottom = '20px'
    button.style.right = '20px'
    button.style.background = '#0070f3'
    button.style.color = 'white'
    button.style.border = 'none'
    button.style.padding = '10px 20px'
    button.style.fontSize = '14px'
    button.style.cursor = 'pointer'
    button.style.borderRadius = '5px'
    button.style.zIndex = '10000'
    button.style.boxShadow = '0 4px 14px rgba(0, 118, 255, 0.3)'
    button.style.fontFamily =
      "-apple-system, system-ui, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    button.style.fontWeight = '500'

    button.addEventListener('mouseover', function () {
      this.style.background = '#0056b3'
    })

    button.addEventListener('mouseout', function () {
      this.style.background = '#0070f3'
    })

    document.body.appendChild(button)

    let isInjecting = false

    function injectScript(path, onload, onerror) {
      if (typeof chrome === 'undefined' || !chrome.runtime?.id) {
        if (onerror) onerror()
        return
      }
      let url
      try {
        url = chrome.runtime.getURL(path)
      } catch (e) {
        if (onerror) onerror()
        return
      }
      const s = document.createElement('script')
      s.src = url
      if (onload) s.onload = onload
      s.onerror = () => {
        s.remove()
        if (onerror) onerror()
      }
      document.body.appendChild(s)
    }

    // Load only shared utils + token.js into page world.
    // apiKeyManager.js stays in the isolated content-script world so Gemini API keys
    // remain in chrome.storage.local and inaccessible to page scripts.
    function clickButton() {
      if (window.location.pathname.startsWith('/login')) return
      if (window.toggleTokenPopup) {
        window.toggleTokenPopup()
      } else if (!isInjecting) {
        isInjecting = true
        injectScript(
          'src/utils/common.js',
          function () {
            injectScript(
              'src/auth/token.js',
              function () {
                isInjecting = false
                if (window.toggleTokenPopup) {
                  window.toggleTokenPopup()
                }
              },
              function () {
                isInjecting = false
              }
            )
          },
          function () {
            isInjecting = false
          }
        )
      }
    }

    button.addEventListener('click', clickButton)

    setTimeout(function () {
      if (window.location.pathname.startsWith('/login')) return
      console.log('Auto-clicking Start Tracking button after 1 second delay')
      clickButton()
    }, 1000)
  })()
}
