// Auto generate password untuk login MUI/Quasar/React di Mentari UNPAM
function generatePasswordFromUsername(username) {
  if (typeof username !== 'string') return ''
  const trimmed = username.trim()
  if (!trimmed) return ''
  const lastSix = trimmed.slice(-6)
  return lastSix.length > 0 ? `unpam#${lastSix}` : ''
}

const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
  window.HTMLInputElement.prototype,
  'value'
)?.set

function setNativeInputValue(input, value) {
  if (nativeInputValueSetter) {
    nativeInputValueSetter.call(input, value)
  } else {
    input.value = value
  }
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function tryAttachAutoPassword() {
  // Cari input username dan password
  const usernameInput =
    document.querySelector('input[name="username"]') ||
    document.querySelector('input[id$=":r2:"]') ||
    document.querySelector('input[aria-label="Username *"]')

  const passwordInput =
    document.querySelector('input[name="password"]') ||
    document.querySelector('input[id$=":r3:"]') ||
    document.querySelector('input[aria-label="Password *"]')

  if (usernameInput && passwordInput) {
    usernameInput._autoPwTarget = passwordInput

    // Cegah double event
    if (!usernameInput._autoPwAttached) {
      usernameInput._lastAutoPassword = ''
      usernameInput.addEventListener('input', function () {
        const target = usernameInput._autoPwTarget
        if (!target) return
        const generated = generatePasswordFromUsername(usernameInput.value)
        if (!generated) return
        const currentPw = target.value
        if (
          !currentPw ||
          (usernameInput._lastAutoPassword &&
            currentPw === usernameInput._lastAutoPassword)
        ) {
          usernameInput._lastAutoPassword = generated
          setNativeInputValue(target, generated)
        }
      })

      // Inisialisasi hanya jika username tidak kosong dan password kosong
      const initialPassword = generatePasswordFromUsername(usernameInput.value)
      if (initialPassword && !passwordInput.value) {
        usernameInput._lastAutoPassword = initialPassword
        setNativeInputValue(passwordInput, initialPassword)
      }

      usernameInput._autoPwAttached = true
      console.log('[MUI] Auto password generator attached!')
    }
  }
}

// Fungsi untuk mengubah background opacity pada elemen dengan class 'bg-1'
function setBg1Opacity() {
  const bg1Els = document.querySelectorAll('.bg-1')
  bg1Els.forEach((el) => {
    el.style.background = 'rgba(13, 56, 247, 0)'
  })
}

// Jalankan sekali saat load
tryAttachAutoPassword()
setBg1Opacity()

// Konsolidasi satu MutationObserver ringan untuk auto-password & .bg-1
if (document.body) {
  let mutationScheduled = false
  const observer = new MutationObserver(() => {
    if (mutationScheduled) return
    mutationScheduled = true
    const run = () => {
      mutationScheduled = false
      tryAttachAutoPassword()
      setBg1Opacity()
    }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run)
    } else {
      setTimeout(run, 16)
    }
  })
  observer.observe(document.body, { childList: true, subtree: true })
}
