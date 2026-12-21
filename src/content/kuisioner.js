// Script untuk mengklik otomatis radio button "Ya" dan scroll ke bawah setelah delay
;(function () {
  let active = true
  let retryTimer = null
  let submitDelayTimer = null
  let submitRetryTimer = null
  const startUrl = window.location.href
  const maxWaitRetries = 3
  let waitRetries = 0

  // Fungsi untuk menunggu elemen muncul di DOM
  function waitForElement(selector, timeout = 10000) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelectorAll(selector)
      if (existing.length > 0) {
        return resolve(existing)
      }

      let timeoutId = null
      const observer = new MutationObserver(() => {
        const found = document.querySelectorAll(selector)
        if (found.length > 0) {
          if (timeoutId) clearTimeout(timeoutId)
          observer.disconnect()
          resolve(found)
        }
      })

      observer.observe(document.body, {
        childList: true,
        subtree: true,
      })

      timeoutId = setTimeout(() => {
        observer.disconnect()
        reject(new Error(`Timeout waiting for element: ${selector}`))
      }, timeout)
    })
  }

  // Fungsi untuk mengklik radio button dan trigger events
  function clickRadioButton(radio) {
    if (!radio.checked) {
      radio.click()
    }
    if (!radio.checked) {
      radio.checked = true
      ;['input', 'change'].forEach((eventType) => {
        radio.dispatchEvent(
          new Event(eventType, {
            bubbles: true,
            cancelable: true,
          })
        )
      })
    }
  }

  // Fungsi untuk mengklik tombol submit
  function clickSubmitButton() {
    // Coba berbagai selector CSS valid untuk menemukan tombol submit
    const submitSelectors = [
      'button.MuiButtonBase-root.MuiButton-root.MuiButton-contained.MuiButton-containedPrimary.MuiButton-sizeSmall.MuiButton-containedSizeSmall',
      'button.MuiButton-containedPrimary[type="button"]',
      'button.MuiButtonBase-root[role="button"]',
      'button.MuiButtonBase-root[tabindex="0"]',
      'button.MuiButton-contained.MuiButton-containedPrimary',
      '.MuiButtonBase-root.MuiButton-root.MuiButton-contained',
      'button:has(.MuiTouchRipple-root)',
      'button[class*="MuiButton-containedPrimary"]',
    ]

    for (const selector of submitSelectors) {
      let buttons = []
      try {
        buttons = document.querySelectorAll(selector)
      } catch (e) {
        continue
      }
      for (const button of buttons) {
        if (
          button.textContent.includes('Submit Kuesioner') &&
          !button.disabled
        ) {
          button.scrollIntoView({ behavior: 'smooth', block: 'center' })
          button.click()
          console.log('Tombol submit ditemukan dan diklik')
          return true
        }
      }
    }

    // Fallback: cari berdasarkan text content di semua button
    const matchedButton = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent.includes('Submit Kuesioner') && !b.disabled
    )
    if (matchedButton) {
      matchedButton.scrollIntoView({ behavior: 'smooth', block: 'center' })
      matchedButton.click()
      console.log('Tombol submit ditemukan melalui text content')
      return true
    }

    console.log('Tombol submit tidak ditemukan')
    return false
  }

  function stopRetries() {
    active = false
    if (retryTimer) {
      clearTimeout(retryTimer)
      retryTimer = null
    }
    if (submitDelayTimer) {
      clearTimeout(submitDelayTimer)
      submitDelayTimer = null
    }
    if (submitRetryTimer) {
      clearTimeout(submitRetryTimer)
      submitRetryTimer = null
    }
    window.removeEventListener('beforeunload', stopRetries)
    window.removeEventListener('pagehide', stopRetries)
    window.removeEventListener('popstate', stopRetries)
  }

  window.addEventListener('beforeunload', stopRetries)
  window.addEventListener('pagehide', stopRetries)
  window.addEventListener('popstate', stopRetries)

  // Fungsi utama yang akan dijalankan setelah delay
  async function executeAfterDelay() {
    if (!active || window.location.href !== startUrl) {
      stopRetries()
      return
    }
    try {
      // Tunggu sampai radio buttons muncul
      const radioButtons = await waitForElement(
        'input[type="radio"][value="1"]'
      )

      if (!active || window.location.href !== startUrl) {
        stopRetries()
        return
      }

      if (radioButtons.length === 0) {
        console.log('Tidak ada radio button ditemukan')
        return
      }

      // Scroll ke bawah secara instan
      window.scrollTo(0, document.body.scrollHeight)

      // Klik semua radio button secara bersamaan
      radioButtons.forEach((radio) => {
        if (radio.offsetParent !== null) {
          clickRadioButton(radio)
        }
      })

      console.log('Semua radio button "Ya" telah diklik')

      // Tunggu lebih lama untuk memastikan semua radio button sudah diproses
      submitDelayTimer = setTimeout(() => {
        if (!active || window.location.href !== startUrl) {
          stopRetries()
          return
        }
        // Coba klik tombol submit beberapa kali
        let attempts = 0
        const maxAttempts = 3

        function trySubmit() {
          if (!active || window.location.href !== startUrl) {
            stopRetries()
            return
          }
          if (attempts >= maxAttempts) {
            console.log('Mencapai batas percobaan klik submit')
            stopRetries()
            return
          }

          if (!clickSubmitButton()) {
            attempts++
            console.log(
              `Mencoba klik submit lagi... (${attempts}/${maxAttempts})`
            )
            submitRetryTimer = setTimeout(trySubmit, 500)
          } else {
            stopRetries()
          }
        }

        trySubmit()
      }, 300)
    } catch (error) {
      waitRetries++
      if (!active || window.location.href !== startUrl || waitRetries > maxWaitRetries) {
        console.log('Berhenti menunggu radio button muncul')
        stopRetries()
        return
      }
      console.log(
        `Menunggu radio button muncul... (${waitRetries}/${maxWaitRetries})`
      )
      retryTimer = setTimeout(executeAfterDelay, 500)
    }
  }

  // Fungsi untuk memastikan DOM sudah siap
  function ensureDOMReady() {
    return new Promise((resolve) => {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', resolve)
      } else {
        resolve()
      }
    })
  }

  // Jalankan script setelah DOM siap
  ensureDOMReady().then(() => {
    // Tunggu sebentar untuk memastikan MUI sudah diinisialisasi
    setTimeout(executeAfterDelay, 300)
  })
})()
