// src/content/home.js
// Toggleable custom logo & background (local bundled assets or user-uploaded image).
;(function () {
  let customBgEnabled = true
  let customBgData = null
  let originalLogoSrc = null
  let originalLogoWidth = null
  let originalBgSrc = null
  let originalBgStyles = null

  function loadSettings() {
    if (
      typeof chrome !== 'undefined' &&
      chrome.storage &&
      chrome.storage.local
    ) {
      chrome.storage.local.get(
        ['custom_bg_enabled', 'custom_bg_data'],
        (res) => {
          customBgEnabled = res?.custom_bg_enabled !== 'false'
          customBgData =
            typeof res?.custom_bg_data === 'string' &&
            res.custom_bg_data.startsWith('data:image/')
              ? res.custom_bg_data
              : null
          applyTheme()
        }
      )

      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return
        if (changes.custom_bg_enabled) {
          customBgEnabled = changes.custom_bg_enabled.newValue !== 'false'
        }
        if (changes.custom_bg_data) {
          const next = changes.custom_bg_data.newValue
          customBgData =
            typeof next === 'string' && next.startsWith('data:image/')
              ? next
              : null
        }
        if (changes.custom_bg_enabled || changes.custom_bg_data) {
          applyTheme()
        }
      })
    }
  }

  function applyTheme() {
    const mentariLogo = document.querySelector(
      'img[src*="MentariLogo-DfuWb4z9.png"], img[data-mentari-logo="true"]'
    )
    if (mentariLogo) {
      if (!originalLogoSrc) {
        originalLogoSrc = mentariLogo.src
        originalLogoWidth = mentariLogo.style.width || ''
        mentariLogo.dataset.mentariLogo = 'true'
      }
      if (customBgEnabled) {
        const target = chrome.runtime.getURL('assets/icons/icon.png')
        if (mentariLogo.src !== target) mentariLogo.src = target
        mentariLogo.style.width = 'auto'
      } else {
        if (mentariLogo.src !== originalLogoSrc) {
          mentariLogo.src = originalLogoSrc
        }
        mentariLogo.style.width = originalLogoWidth
      }
    }

    const bgImage = document.querySelector(
      'img[src*="Background-Dt75uuh7.jpg"], img[data-mentari-bg="true"]'
    )
    if (bgImage) {
      if (!originalBgSrc) {
        originalBgSrc = bgImage.src
        originalBgStyles = {
          width: bgImage.style.width || '',
          height: bgImage.style.height || '',
          objectFit: bgImage.style.objectFit || '',
          objectPosition: bgImage.style.objectPosition || '',
        }
        bgImage.dataset.mentariBg = 'true'
      }
      if (customBgEnabled) {
        const isMobile = window.innerWidth <= 768
        const defaultSrc = chrome.runtime.getURL(
          isMobile
            ? 'assets/img/crDroid-logo-mobile.jpg'
            : 'assets/img/crDroid-logo.jpg'
        )
        const targetSrc = customBgData || defaultSrc
        if (bgImage.src !== targetSrc) bgImage.src = targetSrc
        bgImage.style.width = '100%'
        bgImage.style.height = '100%'
        bgImage.style.objectFit = 'cover'
        bgImage.style.objectPosition = 'center'
      } else {
        if (bgImage.src !== originalBgSrc) bgImage.src = originalBgSrc
        if (originalBgStyles) {
          bgImage.style.width = originalBgStyles.width
          bgImage.style.height = originalBgStyles.height
          bgImage.style.objectFit = originalBgStyles.objectFit
          bgImage.style.objectPosition = originalBgStyles.objectPosition
        }
      }
    }

    const h5Element = document.querySelector(
      '.MuiTypography-root.MuiTypography-h5'
    )
    if (h5Element && customBgEnabled) {
      h5Element.style.lineHeight = '0.334'
    }
  }

  loadSettings()
  setInterval(applyTheme, 700)
})()
