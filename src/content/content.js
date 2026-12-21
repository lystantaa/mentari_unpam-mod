if (window.location.href === 'https://mentari.unpam.ac.id/login') {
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

    function injectScript(path, onload) {
      const s = document.createElement('script')
      s.src = chrome.runtime.getURL(path)
      if (onload) s.onload = onload
      document.body.appendChild(s)
    }

    // Load only shared utils + token.js into page world.
    // apiKeyManager.js stays in the isolated content-script world so Gemini API keys
    // remain in chrome.storage.local and inaccessible to page scripts.
    function clickButton() {
      if (window.toggleTokenPopup) {
        window.toggleTokenPopup()
      } else {
        injectScript('src/utils/common.js', function () {
          injectScript('src/auth/token.js', function () {
            if (window.toggleTokenPopup) {
              window.toggleTokenPopup()
            }
          })
        })
      }
    }

    button.addEventListener('click', clickButton)

    setTimeout(function () {
      console.log('Auto-clicking Start Tracking button after 1 second delay')
      clickButton()
    }, 1000)
  })()
}
