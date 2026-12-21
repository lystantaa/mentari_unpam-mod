document.addEventListener('DOMContentLoaded', () => {
  const manifest = chrome.runtime.getManifest()
  const versionBadge = document.getElementById('versionBadge')
  const activeModelEl = document.getElementById('activeModel')
  const statusMsg = document.getElementById('statusMsg')

  if (versionBadge && manifest?.version) {
    versionBadge.textContent = `v${manifest.version}`
  }

  if (activeModelEl && chrome.storage?.local) {
    chrome.storage.local.get(['gemini_model'], (res) => {
      if (chrome.runtime?.lastError) return
      if (res?.gemini_model) {
        activeModelEl.textContent = res.gemini_model
      }
    })
  }

  const runBtn = document.getElementById('runToken')
  if (runBtn) {
    runBtn.addEventListener('click', async () => {
      try {
        const [tab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        })
        if (!tab?.id || !tab.url?.startsWith('https://mentari.unpam.ac.id/')) {
          if (statusMsg) {
            statusMsg.textContent = 'Buka halaman mentari.unpam.ac.id terlebih dahulu.'
          }
          return
        }
        const results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: 'MAIN',
          func: () => {
            if (typeof window.toggleTokenPopup === 'function') {
              window.toggleTokenPopup()
              return true
            }
            return false
          },
        })
        if (statusMsg) {
          statusMsg.textContent = results?.[0]?.result
            ? ''
            : 'Panel belum siap. Refresh halaman Mentari atau keluar dari halaman login.'
        }
      } catch (err) {
        if (statusMsg) {
          statusMsg.textContent = 'Ekstensi tidak dapat dijalankan di tab ini.'
        }
      }
    })
  }
})
