;(async () => {
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  function escapeHtml(value) {
    return window.MentariMod.escapeHtml(value)
  }

  let autoFinishEnabled = false
  try {
    autoFinishEnabled = localStorage.getItem('auto_finish_quiz') === 'true'
  } catch (e) {
    autoFinishEnabled = false
  }
  if (window.MentariMod?.hasExtensionStorage()) {
    try {
      const res = await window.MentariMod.storageGet(['auto_finish_quiz'])
      if (res && res.auto_finish_quiz !== undefined) {
        autoFinishEnabled = String(res.auto_finish_quiz) === 'true'
      }
    } catch (e) {
      // Keep fallback value
    }
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.auto_finish_quiz) {
        autoFinishEnabled = String(changes.auto_finish_quiz.newValue) === 'true'
      }
    })
  }

  // Get Gemini API key from chrome.storage.local (via MentariMod)
  async function getGeminiApiKey() {
    const key = await window.MentariMod.getGeminiApiKey()

    if (key) {
      return key
    }

    // If not found in chrome.storage.local, show an error
    const errorMsg = document.createElement('div')
    errorMsg.style =
      'position:fixed;top:20px;left:50%;transform:translateX(-50%);background:#f44336;color:white;padding:12px 20px;border-radius:6px;box-shadow:0 3px 15px rgba(0,0,0,0.3);z-index:10000;font-family:system-ui;'
    errorMsg.innerHTML = `<div style="display:flex;align-items:center;gap:10px;">
    <span>❌</span>
    <span>API Key tidak ditemukan. Pastikan Anda telah mengatur API Key di ApiKeyManager.</span>
  </div>`
    document.body.appendChild(errorMsg)

    setTimeout(() => {
      errorMsg.style.opacity = '0'
      errorMsg.style.transition = 'opacity 0.5s ease'
      setTimeout(() => errorMsg.remove(), 500)
    }, 5000)

    throw new Error('Gemini API Key not found in chrome.storage.local')
  }

  try {
    const GEMINI_API_KEY = await getGeminiApiKey()
    const initialQuizUrl = window.location.href
    let quizStopped = false
    let fetchPollInterval = null
    let isFetchingQuiz = false
    let autoAnswerTimer = null
    let activeRunCleanup = null
    const trackedTimeouts = new Set()
    const trackedObservers = new Set()

    function trackTimeout(fn, ms) {
      const id = setTimeout(() => {
        trackedTimeouts.delete(id)
        if (quizStopped || window.location.href !== initialQuizUrl) return
        fn()
      }, ms)
      trackedTimeouts.add(id)
      return id
    }

    function untrackTimeout(id) {
      if (id !== null && id !== undefined) {
        clearTimeout(id)
        trackedTimeouts.delete(id)
      }
    }

    function trackObserver(observer) {
      trackedObservers.add(observer)
      return observer
    }

    function disconnectObserver(observer) {
      if (observer) {
        observer.disconnect()
        trackedObservers.delete(observer)
      }
    }

    function stopFetchPolling() {
      if (fetchPollInterval) {
        clearInterval(fetchPollInterval)
        fetchPollInterval = null
      }
    }

    function cleanupActiveRun() {
      if (activeRunCleanup) {
        const cleanup = activeRunCleanup
        activeRunCleanup = null
        cleanup()
      } else if (autoAnswerTimer) {
        clearInterval(autoAnswerTimer)
        autoAnswerTimer = null
      }
    }

    function cleanupAllQuizResources() {
      if (quizStopped) return
      quizStopped = true
      stopFetchPolling()
      cleanupActiveRun()
      trackedTimeouts.forEach((id) => clearTimeout(id))
      trackedTimeouts.clear()
      trackedObservers.forEach((observer) => observer.disconnect())
      trackedObservers.clear()
      window.removeEventListener('beforeunload', cleanupAllQuizResources)
      window.removeEventListener('pagehide', cleanupAllQuizResources)
      window.removeEventListener('popstate', handleNavigationChange)
      window.removeEventListener('hashchange', handleNavigationChange)
    }

    function handleNavigationChange() {
      if (window.location.href !== initialQuizUrl) {
        cleanupAllQuizResources()
      }
    }

    window.addEventListener('beforeunload', cleanupAllQuizResources)
    window.addEventListener('pagehide', cleanupAllQuizResources)
    window.addEventListener('popstate', handleNavigationChange)
    window.addEventListener('hashchange', handleNavigationChange)

    function createPopup() {
      const popup = document.createElement('div')
      popup.style =
        'position:fixed;z-index:10000;min-width:300px;max-width:450px;width:auto;top:20px;right:20px;background:#1e1e1e;color:#fff;border-radius:8px;box-shadow:0 4px 12px rgba(0,0,0,0.5);font-family:system-ui;font-size:13px;border:1px solid #333;overflow:hidden;'

      const header = document.createElement('div')
      header.style =
        'padding:10px 14px;background:#2a2a2a;color:#fff;cursor:move;user-select:none;display:flex;justify-content:space-between;align-items:center;font-weight:500;border-bottom:1px solid #333;'
      header.innerHTML = `
        <div>Quiz Helper</div>
        <div style="display:flex;gap:8px;">
          <button id="toggle-popup" style="background:none;border:none;color:#999;cursor:pointer;padding:0;width:24px;height:24px;display:flex;align-items:center;justify-content:center;font-size:16px;transition:color 0.2s;">−</button>
          <button id="close-popup" style="background:none;border:none;color:#999;cursor:pointer;padding:0;width:24px;height:24px;display:flex;align-items:center;justify-content:center;font-size:16px;transition:color 0.2s;">×</button>
        </div>
      `

      const content = document.createElement('div')
      content.id = 'popup-content'
      content.style = 'padding:12px;max-height:500px;overflow-y:auto;'

      // Add hover effects for buttons (deduplicated)
      if (!document.getElementById('quiz-helper-style')) {
        const style = document.createElement('style')
        style.id = 'quiz-helper-style'
        style.textContent = `
          #toggle-popup:hover, #close-popup:hover { color: #fff !important; }
          .q-tooltip { background: #2a2a2a !important; border-color: #333 !important; }
          .explanation-tooltip { background: #2a2a2a !important; border-color: #333 !important; }
        `
        document.head.appendChild(style)
      }

      popup.appendChild(header)
      popup.appendChild(content)
      document.body.appendChild(popup)

      let isDragging = false
      let offsetX, offsetY

      const onMouseMove = (e) => {
        if (!isDragging) return
        popup.style.left = e.clientX - offsetX + 'px'
        popup.style.top = e.clientY - offsetY + 'px'
        popup.style.right = 'auto'
      }

      const onMouseUp = () => {
        isDragging = false
      }

      header.addEventListener('mousedown', (e) => {
        isDragging = true
        offsetX = e.clientX - popup.getBoundingClientRect().left
        offsetY = e.clientY - popup.getBoundingClientRect().top
      })

      document.addEventListener('mousemove', onMouseMove)
      document.addEventListener('mouseup', onMouseUp)

      const removeDragListeners = () => {
        document.removeEventListener('mousemove', onMouseMove)
        document.removeEventListener('mouseup', onMouseUp)
      }

      const removePopup = () => {
        removeDragListeners()
        cleanupAllQuizResources()
        popup.remove()
      }

      window.addEventListener('beforeunload', removeDragListeners, { once: true })
      window.addEventListener('pagehide', removeDragListeners, { once: true })

      let isOpen = true

      document.getElementById('toggle-popup').addEventListener('click', () => {
        if (isOpen) {
          content.style.display = 'none'
          document.getElementById('toggle-popup').textContent = '+'
        } else {
          content.style.display = 'block'
          popup.style.height = 'auto'
          document.getElementById('toggle-popup').textContent = '−'
        }
        isOpen = !isOpen
      })

      document
        .getElementById('close-popup')
        .addEventListener('click', removePopup)

      return {
        element: popup,
        content: content,
        remove: removePopup,
      }
    }

    function cleanText(html) {
      if (!html) return ''

      const doc = new DOMParser().parseFromString(String(html), 'text/html')
      const body = doc.body

      const tables = body.querySelectorAll('table')
      tables.forEach((table) => {
        let tableText = '\n==TABLE==\n'
        const rows = table.querySelectorAll('tr')

        rows.forEach((row, idx) => {
          const cells = row.querySelectorAll('td, th')
          const rowText = Array.from(cells)
            .map((cell) => cell.textContent.trim())
            .join(' | ')
          tableText += rowText + '\n'
          if (idx === 0 && row.querySelectorAll('th').length > 0) {
            tableText += '-'.repeat(rowText.length) + '\n'
          }
        })

        tableText += '==END TABLE==\n'
        const pre = doc.createElement('pre')
        pre.textContent = tableText
        table.parentNode.replaceChild(pre, table)
      })

      return body.innerHTML
        .replace(/<h[1-6][^>]*>(.*?)<\/h[1-6]>/gi, '\n=== $1 ===\n\n')
        .replace(/<strong>(.*?)<\/strong>/gi, '*$1*')
        .replace(/<em>(.*?)<\/em>/gi, '_$1_')
        .replace(/<\/p>/g, '\n\n')
        .replace(/<br\s*\/?>/g, '\n')
        .replace(/<ul[^>]*>/g, '\n')
        .replace(/<\/ul>/g, '\n')
        .replace(/<ol[^>]*>/g, '\n')
        .replace(/<\/ol>/g, '\n')
        .replace(/<li>/g, '• ')
        .replace(/<\/li>/g, '\n')
        .replace(/<img[^>]*alt="([^"]*)"[^>]*>/gi, '[IMG: $1]')
        .replace(/<img[^>]*>/gi, '[IMG]')
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/\n\s*\n\s*\n/g, '\n\n')
        .trim()
    }

    // Modify the askGemini function to immediately apply answer after generation
    async function askGemini(question, options, questionId, questionIndex) {
      console.log(
        `Processing question #${questionIndex}: "${question.substring(
          0,
          100
        )}..."`
      )

      // Format pilihan jawaban
      const optionsText = options
        .map((opt, i) => `${String.fromCharCode(97 + i)}. ${opt}`)
        .join('\n')

      // Prompt yang lebih ketat untuk meningkatkan akurasi
      const prompt = `
Pertanyaan:
"""
${question}
"""

Pilihan jawaban:
"""
${optionsText}
"""
Berikan jawaban akhir HANYA dengan huruf (a, b, c, d, atau e) pada baris terakhir
Format jawaban akhir sebagai: "Jawaban: [huruf]"`

      try {
        let retries = 3
        let geminiResult = null

        const startTime = performance.now()

        while (retries > 0 && !geminiResult) {
          try {
            const model = await window.MentariMod.getGeminiModel()
            const response = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-goog-api-key': GEMINI_API_KEY,
                },
                body: JSON.stringify({
                  contents: [{ parts: [{ text: prompt }] }],
                  generationConfig: {
                    temperature: 0.9,
                    maxOutputTokens: 1536,
                    topP: 0.95,
                    topK: 40,
                  },
                }),
              }
            )

            if (!response.ok) {
              const errData = await response.json().catch(() => ({}))
              const msg = window.MentariMod.formatGeminiError(response.status, errData)
              console.error(`API error: ${response.status}`, msg)
              const err = new Error(msg)
              if ([401, 403, 404].includes(response.status)) {
                err.noRetry = true
              }
              throw err
            }

            const data = await response.json()
            geminiResult = data
          } catch (error) {
            if (error.noRetry) throw error
            console.warn(`Retry ${4 - retries}/3: ${error.message}`)
            retries--
            if (retries === 0) throw error
            await new Promise((resolve) =>
              setTimeout(resolve, 1500 * (4 - retries))
            )
          }
        }

        const processingTime = ((performance.now() - startTime) / 1000).toFixed(
          2
        )
        const answerText =
          geminiResult?.candidates?.[0]?.content?.parts?.[0]?.text || ''

        // Mencari jawaban dengan regex yang lebih ketat
        let answerLetter = null
        const answerPatterns = [
          /Jawaban\s*:\s*([a-e])/i, // Format utama
          /\b([a-e])\b\s*$/i, // Huruf tunggal di akhir teks
          /.*(Pilihan [a-e] yang benar adalah|Maka jawabannya adalah)\s*([a-e])/i, // Variasi lainnya
        ]

        for (const pattern of answerPatterns) {
          const match = answerText.match(pattern)
          if (match) {
            const candidate = (match[2] || match[1] || '').toLowerCase()
            if (/^[a-e]$/.test(candidate)) {
              answerLetter = candidate
              break
            }
          }
        }

        if (!answerLetter) {
          console.warn(
            'AI response did not contain a clear answer. Logging full response:'
          )
          console.warn(answerText)
        }

        const result = {
          letter: answerLetter,
          explanation: answerText.trim(),
        }

        console.log(
          `Question #${questionIndex} processed in ${processingTime}s`
        )
        console.log(`Answer: ${result.letter || 'Unable to determine'}`)

        return result
      } catch (error) {
        console.error(`Error processing question #${questionIndex}:`, error)
        return { letter: null, explanation: `Error: ${error.message}` }
      }
    }

    // Modify the fallbackAnswerExtractor to immediately apply answer
    async function fallbackAnswerExtractor(
      question,
      options,
      questionId,
      questionIndex
    ) {
      try {
        const keywords = question
          .toLowerCase()
          .replace(/[.,?!;:()]/g, '')
          .split(/\s+/)
          .filter((word) => word.length > 3)

        let bestMatchIndex = 0
        let bestMatchScore = 0

        options.forEach((option, index) => {
          const optionText = option.toLowerCase()
          let score = 0

          keywords.forEach((keyword) => {
            if (optionText.includes(keyword)) {
              score += 1
            }
          })

          if (score > bestMatchScore) {
            bestMatchScore = score
            bestMatchIndex = index
          }
        })

        if (bestMatchScore === 0 && options.length > 1) {
          bestMatchIndex = 1
        }

        const letter = String.fromCharCode(97 + bestMatchIndex)

        const result = {
          letter: letter,
          explanation:
            'Maaf, analisis mendalam tidak tersedia. Jawaban ini adalah perkiraan berdasarkan kata kunci dalam pertanyaan dan pilihan.',
        }

        return result
      } catch (e) {
        return {
          letter: options.length > 0 ? 'a' : null,
          explanation:
            'Tidak dapat menganalisis. Memilih opsi pertama sebagai default.',
        }
      }
    }

    // Improved selectRadioAnswer function for better reliability
    function selectRadioAnswer(questionIndex, answerLetter) {
      const answerIndex = answerLetter.charCodeAt(0) - 97

      // Expanded list of selectors to find radio buttons across different quiz platforms
      const radioSelectors = [
        `.MuiStack-root.css-1kic1uf .MuiFormControlLabel-root:nth-child(${
          answerIndex + 1
        }) .MuiRadio-root`,
        `input[type="radio"][name="jawaban[${questionIndex}]"][value="${answerIndex}"]`,
        `input[type="radio"][name="soal_${
          questionIndex + 1
        }"][value="${answerIndex}"]`,
        `input[type="radio"][value="${answerIndex}"][data-question-id="${
          questionIndex + 1
        }"]`,
        // More generic selectors
        `.question-container:nth-child(${
          questionIndex + 1
        }) input[type="radio"]:nth-child(${answerIndex + 1})`,
        `#question-${
          questionIndex + 1
        } input[type="radio"][value="${answerIndex}"]`,
        // Additional selectors for better compatibility
        `form .MuiRadio-root:nth-of-type(${answerIndex + 1})`,
        `.css-1675apn .MuiFormControlLabel-root:nth-child(${
          answerIndex + 1
        }) input`,
        `[name^="jawaban"][value="${answerIndex}"]`,
      ]

      let radioButton = null
      for (const selector of radioSelectors) {
        try {
          radioButton = document.querySelector(selector)
          if (radioButton) break
        } catch (e) {
          continue
        }
      }

      if (radioButton) {
        // Create and dispatch both change and click events for better compatibility
        radioButton.checked = true

        // Dispatch change event
        const changeEvent = new Event('change', { bubbles: true })
        radioButton.dispatchEvent(changeEvent)

        // Dispatch click event
        const clickEvent = new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          view: window,
        })
        radioButton.dispatchEvent(clickEvent)

        return true
      }

      return false
    }
    function findVisibleButton(selector, textPatterns = null) {
      let buttons = []
      try {
        buttons = document.querySelectorAll(selector)
      } catch (e) {
        return null
      }
      for (const btn of buttons) {
        if (!btn || btn.disabled || btn.offsetParent === null) continue
        if (!textPatterns) return btn
        const text = (btn.textContent || '').toLowerCase()
        if (textPatterns.some((pattern) => text.includes(pattern))) {
          return btn
        }
      }
      return null
    }

    // Improve the next button clicking function
    // Optimized clickNextButton function
    function clickNextButton() {
      const nextButtonMatchers = [
        { selector: 'button:has(svg[data-testid="KeyboardTabIcon"])' },
        { selector: 'button.MuiButton-contained', text: ['next', 'selanjutnya'] },
        { selector: 'button.next-button' },
        { selector: 'button[type="submit"]' },
        { selector: 'input[type="button"][value="Next"]' },
        { selector: 'button.btn-primary:not(:disabled)' },
        { selector: 'button', text: ['next', 'selanjutnya'] },
        { selector: 'button.css-1hw9j7s' },
        { selector: '[aria-label="next"]' },
        { selector: '.MuiButtonBase-root', text: ['next'] },
      ]

      for (const matcher of nextButtonMatchers) {
        const nextButton = findVisibleButton(matcher.selector, matcher.text)
        if (nextButton) {
          nextButton.click()
          return true
        }
      }

      // Cek toggle auto_finish_quiz (tersinkron dengan chrome.storage.local)
      if (!autoFinishEnabled) {
        return false
      }

      // If no next button is found, try to click Selesai Quiz button
      const selesaiMatchers = [
        { selector: 'button.MuiButtonBase-root', text: ['selesai quiz'] },
        { selector: 'button.MuiButton-contained', text: ['selesai quiz'] },
        { selector: 'button:has(svg[data-testid="DoneAllIcon"])' },
        { selector: 'button', text: ['selesai quiz'] },
      ]

      for (const matcher of selesaiMatchers) {
        const selesaiButton = findVisibleButton(matcher.selector, matcher.text)
        if (selesaiButton) {
          console.log('Found Selesai Quiz button, clicking...')
          selesaiButton.click()

          // Start watching for the second "Ya" button after clicking Selesai Quiz
          trackTimeout(() => {
            const tryClickConfirm = (obs) => {
              try {
                const confirmButton = document
                  .querySelector(
                    'button.MuiButtonBase-root.MuiButton-root.MuiButton-outlined.MuiButton-outlinedPrimary svg[data-testid="ThumbUpOffAltRoundedIcon"]'
                  )
                  ?.closest('button')

                if (confirmButton) {
                  console.log(
                    "Found confirmation dialog after Selesai Quiz, clicking 'Ya'..."
                  )
                  confirmButton.click()
                  if (obs) disconnectObserver(obs)
                  return true
                }
              } catch (error) {
                console.debug('Selector check in progress...')
              }
              return false
            }

            if (tryClickConfirm(null)) return

            const observer = trackObserver(
              new MutationObserver(() => {
                if (quizStopped || window.location.href !== initialQuizUrl) {
                  disconnectObserver(observer)
                  return
                }
                tryClickConfirm(observer)
              })
            )

            observer.observe(document.body, {
              childList: true,
              subtree: true,
              attributes: false,
              characterData: false,
            })

            trackTimeout(() => disconnectObserver(observer), 15000)
          }, 500)

          return true
        }
      }

      return false
    }

    // Hitung jeda acak per soal agar total waktu pengerjaan berkisar 40-60 detik
    function buildQuestionDelays(count, minTotalMs = 40000, maxTotalMs = 60000) {
      if (count <= 0) return []
      const safeMinTotal = Math.max(0, minTotalMs)
      const safeMaxTotal = Math.max(safeMinTotal, maxTotalMs)
      const targetTotalMs =
        safeMinTotal +
        Math.floor(Math.random() * (safeMaxTotal - safeMinTotal + 1))
      const minPerQ = Math.min(2000, Math.floor(safeMinTotal / count))
      const remainingPool = Math.max(0, targetTotalMs - minPerQ * count)
      const weights = Array.from({ length: count }, () => 0.75 + Math.random() * 0.5)
      const weightSum = weights.reduce((sum, w) => sum + w, 0)
      const delays = weights.map(
        (w) => minPerQ + Math.floor((w / weightSum) * remainingPool)
      )

      let diff = targetTotalMs - delays.reduce((sum, ms) => sum + ms, 0)
      let idx = 0
      while (diff !== 0) {
        if (diff > 0) {
          delays[idx % count] += 1
          diff--
        } else if (delays[idx % count] > minPerQ) {
          delays[idx % count] -= 1
          diff++
        } else {
          break
        }
        idx++
      }
      return delays
    }

    // Check if all answers are ready and answer questions sequentially with pacing
    function sequentiallyAnswerAllQuestions() {
      if (
        quizStopped ||
        window.location.href !== initialQuizUrl ||
        !document.getElementById('auto-answer')?.checked ||
        !allQuestionsAnswered
      )
        return

      // Cancel any previous run before starting a new one
      cleanupActiveRun()

      // Get all questions in order
      const questions = Array.from(questionData.values()).sort(
        (a, b) => a.index - b.index
      )
      const delaysMs = buildQuestionDelays(questions.length, 40000, 60000)
      const totalSeconds = Math.round(
        delaysMs.reduce((sum, ms) => sum + ms, 0) / 1000
      )
      const progressText = document.getElementById('progress-text')
      const startQuizUrl = window.location.href
      let currentQuestionIndex = 0
      let noNextButtonCount = 0
      let retryTimeout = null
      let runStopped = false
      const runTimeouts = new Set()

      function getOrCreateSkipButton() {
        let btn = document.getElementById('quiz-skip-wait-btn')
        if (!btn && progressText && progressText.parentElement) {
          btn = document.createElement('button')
          btn.id = 'quiz-skip-wait-btn'
          btn.type = 'button'
          btn.textContent = 'Lanjut Sekarang'
          btn.style.cssText =
            'display:none;margin-top:6px;padding:4px 10px;background:#2563eb;color:#fff;border:none;border-radius:5px;font-size:11px;font-weight:600;cursor:pointer;'
          progressText.insertAdjacentElement('afterend', btn)
        }
        return btn
      }

      function hideSkipButton() {
        const btn = document.getElementById('quiz-skip-wait-btn')
        if (btn) {
          btn.onclick = null
          btn.style.display = 'none'
        }
      }

      function scheduleRunTimeout(fn, ms) {
        const id = trackTimeout(() => {
          runTimeouts.delete(id)
          if (runStopped || quizStopped || window.location.href !== startQuizUrl) return
          fn()
        }, ms)
        runTimeouts.add(id)
        return id
      }

      function cleanupQuizTimers() {
        runStopped = true
        if (autoAnswerTimer) {
          clearInterval(autoAnswerTimer)
          autoAnswerTimer = null
        }
        if (retryTimeout) {
          untrackTimeout(retryTimeout)
          runTimeouts.delete(retryTimeout)
          retryTimeout = null
        }
        runTimeouts.forEach((id) => untrackTimeout(id))
        runTimeouts.clear()
        hideSkipButton()
        window.removeEventListener('beforeunload', cleanupQuizTimers)
        window.removeEventListener('pagehide', cleanupQuizTimers)
        window.removeEventListener('popstate', cleanupQuizTimers)
        window.removeEventListener('hashchange', cleanupQuizTimers)
        if (activeRunCleanup === cleanupQuizTimers) {
          activeRunCleanup = null
        }
      }

      activeRunCleanup = cleanupQuizTimers
      window.addEventListener('beforeunload', cleanupQuizTimers)
      window.addEventListener('pagehide', cleanupQuizTimers)
      window.addEventListener('popstate', cleanupQuizTimers)
      window.addEventListener('hashchange', cleanupQuizTimers)

      console.log(
        `Menjalankan pengerjaan bertahap (${questions.length} soal, target ±${totalSeconds} detik)`
      )

      function waitWithCountdown(delayMs, qNumber, totalQ, remainingTotalMs, onDone) {
        if (runStopped || quizStopped || window.location.href !== startQuizUrl) {
          cleanupQuizTimers()
          return
        }
        const start = Date.now()
        const end = start + delayMs
        const skipBtn = getOrCreateSkipButton()
        let finished = false

        const finishWait = () => {
          if (finished) return
          finished = true
          if (skipBtn) skipBtn.onclick = null
          if (autoAnswerTimer) {
            clearInterval(autoAnswerTimer)
            autoAnswerTimer = null
          }
          hideSkipButton()
          if (!runStopped && !quizStopped && window.location.href === startQuizUrl) {
            onDone()
          } else {
            cleanupQuizTimers()
          }
        }

        const updateLabel = () => {
          if (!progressText) return
          const leftMs = Math.max(0, end - Date.now())
          const leftSec = Math.ceil(leftMs / 1000)
          const totalLeftSec = Math.ceil(
            (leftMs + remainingTotalMs) / 1000
          )
          const actionLabel = qNumber === totalQ ? 'selesai' : 'lanjut'
          progressText.textContent = `⏳ Soal ${qNumber}/${totalQ} — ${actionLabel} dalam ${leftSec} dtk (sisa ±${totalLeftSec} dtk)`
          progressText.style.color = '#facc15'
        }

        if (skipBtn) {
          skipBtn.style.display = 'inline-block'
          skipBtn.onclick = finishWait
        }

        updateLabel()
        if (autoAnswerTimer) clearInterval(autoAnswerTimer)
        autoAnswerTimer = setInterval(() => {
          if (runStopped || quizStopped || window.location.href !== startQuizUrl) {
            cleanupQuizTimers()
            return
          }
          if (Date.now() >= end) {
            finishWait()
          } else {
            updateLabel()
          }
        }, 250)
      }

      // Function to process next question
      function processNextQuestion() {
        if (runStopped || quizStopped || window.location.href !== startQuizUrl) {
          cleanupQuizTimers()
          return
        }
        if (currentQuestionIndex >= questions.length) {
          stopFetchPolling()
          cleanupQuizTimers()
          if (progressText) {
            progressText.textContent = '✅ Selesai menjawab semua soal!'
            progressText.style.color = '#4CAF50'
          }
          return
        }

        const question = questions[currentQuestionIndex]
        const selected = selectRadioAnswer(question.index, question.answer)

        if (selected) {
          const isAutoNext = document.getElementById('auto-next')?.checked
          const delayMs = delaysMs[currentQuestionIndex] || 8000
          const remainingAfterMs = delaysMs
            .slice(currentQuestionIndex + 1)
            .reduce((sum, ms) => sum + ms, 0)

          if (isAutoNext) {
            waitWithCountdown(
              delayMs,
              currentQuestionIndex + 1,
              questions.length,
              remainingAfterMs,
              () => {
                if (clickNextButton()) {
                  noNextButtonCount = 0
                  currentQuestionIndex++
                  retryTimeout = scheduleRunTimeout(processNextQuestion, 300)
                } else {
                  noNextButtonCount++
                  if (noNextButtonCount >= 2) {
                    console.log(
                      'No next button found twice, trying to finish quiz...'
                    )
                    if (autoAnswerTimer) {
                      clearInterval(autoAnswerTimer)
                      autoAnswerTimer = null
                    }
                    if (retryTimeout) {
                      untrackTimeout(retryTimeout)
                      runTimeouts.delete(retryTimeout)
                      retryTimeout = null
                    }
                    hideSkipButton()
                    stopFetchPolling()
                    if (progressText) {
                      progressText.textContent = autoFinishEnabled
                        ? '✅ Semua soal terjawab, menyelesaikan quiz...'
                        : '✅ Semua soal terjawab! Silakan klik "Selesai Quiz".'
                      progressText.style.color = '#4CAF50'
                    }
                    for (let i = 0; i < 3; i++) {
                      scheduleRunTimeout(() => {
                        clickNextButton()
                        if (i === 2) {
                          cleanupQuizTimers()
                        }
                      }, i * 100)
                    }
                  } else {
                    retryTimeout = scheduleRunTimeout(processNextQuestion, 500)
                  }
                }
              }
            )
          } else {
            currentQuestionIndex++
            retryTimeout = scheduleRunTimeout(processNextQuestion, 300)
          }
        } else {
          // If failed to select answer, retry quickly without wasting question delay
          retryTimeout = scheduleRunTimeout(processNextQuestion, 300)
        }
      }

      // Start processing questions
      processNextQuestion()
    }

    let localStorageData = null
    try {
      localStorageData = localStorage.getItem('access')
    } catch (e) {
      throw new Error('Tidak dapat mengakses token akses')
    }
    if (!localStorageData) throw new Error('Token akses tidak ditemukan')

    let accessData
    try {
      accessData = JSON.parse(localStorageData)
    } catch (e) {
      throw new Error('Error parsing data token')
    }

    if (
      !Array.isArray(accessData) ||
      accessData.length === 0 ||
      !accessData[0].token
    ) {
      throw new Error('Struktur token tidak valid')
    }

    const token = accessData[0].token
    const quizId = window.location.href.split('/').pop()
    const apiUrl = `https://mentari.unpam.ac.id/api/quiz/soal/${quizId}`

    const popup = createPopup()
    popup.content.innerHTML =
      '<div style="text-align:center;padding:20px;">' +
      '<div style="margin-bottom:15px;position:relative;">' +
      '<div style="width:60px;height:60px;margin:0 auto 15px;background:#2a2a2a;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2px solid #333;">' +
      '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#4CAF50" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M12 2v8M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h8M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>' +
      '</svg>' +
      '</div>' +
      '<div style="font-size:16px;font-weight:500;color:#4CAF50;margin-bottom:8px;text-shadow:0 2px 4px rgba(0,0,0,0.2);">Memuat Quiz</div>' +
      '<div style="color:#999;font-size:13px;line-height:1.4;max-width:280px;margin:0 auto;">Mohon tunggu sebentar...</div>' +
      '</div>' +
      '<div style="width:100%;height:4px;background:#2a2a2a;border-radius:2px;overflow:hidden;position:relative;">' +
      '<div id="load-progress" style="position:absolute;top:0;left:0;width:30%;height:100%;background:#4CAF50;animation:pulse 1.5s ease-in-out infinite;"></div>' +
      '</div>' +
      '<style>' +
      '@keyframes pulse {' +
      '0% { transform: translateX(-100%); }' +
      '100% { transform: translateX(400%); }' +
      '}' +
      '</style>' +
      '</div>'

    const processedQuestions = new Set()
    const questionData = new Map()
    let allQuestionsAnswered = false

    // Modify the fetchAndProcess function to be more aggressive in checking
    async function fetchAndProcess() {
      if (quizStopped || window.location.href !== initialQuizUrl) {
        cleanupAllQuizResources()
        return
      }
      if (isFetchingQuiz) return
      isFetchingQuiz = true

      const hasRenderedAnswers = Boolean(
        popup.content.querySelector('#answers-container')
      )

      const showCheckingState = () => {
        if (hasRenderedAnswers) return
        popup.content.innerHTML = `
          <div style="text-align:center;padding:20px;">
            <div style="margin-bottom:15px;position:relative;">
              <div style="width:60px;height:60px;margin:0 auto 15px;background:#2a2a2a;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2px solid #333;animation:spin 1s linear infinite;">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#4CAF50" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="animation:spin 1s linear infinite;">
                  <path d="M12 2v8M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h8M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
                </svg>
              </div>
              <div style="font-size:16px;font-weight:500;color:#4CAF50;margin-bottom:8px;text-shadow:0 2px 4px rgba(0,0,0,0.2);">Memeriksa Quiz...</div>
              <div style="color:#999;font-size:13px;line-height:1.4;max-width:280px;margin:0 auto;">Mencari tombol "Mulai Quiz"</div>
            </div>
            <div style="width:100%;height:4px;background:#2a2a2a;border-radius:2px;overflow:hidden;position:relative;">
              <div style="position:absolute;top:0;left:0;width:30%;height:100%;background:#4CAF50;animation:pulse 0.8s ease-in-out infinite;"></div>
            </div>
            <style>
              @keyframes pulse {
                0% { transform: translateX(-100%); }
                100% { transform: translateX(400%); }
              }
              @keyframes spin {
                0% { transform: rotate(0deg); }
                100% { transform: rotate(360deg); }
              }
            </style>
          </div>
        `
      }

      try {
        const response = await fetch(apiUrl, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          // Add cache control to prevent caching
          cache: 'no-store',
        })

        if (!response.ok) {
          showCheckingState()
          return
        }

        const data = await response.json()
        if (!data || !data.data) {
          showCheckingState()
          return
        }

        await processQuiz(data)
      } catch (error) {
        console.error('Error:', error)
        showCheckingState()
      } finally {
        isFetchingQuiz = false
      }
    }

    // Modify the processQuiz function to gather all answers first
    async function processQuiz(quizData) {
      const isFirstRun = !popup.content.querySelector('#answers-container')

      if (isFirstRun) {
        popup.content.innerHTML = `
      <div style="margin-bottom:15px;">
            <div id="progress-text" style="font-size:12px;margin-bottom:8px;color:#999;font-weight:500;">Mencari jawaban...</div>
            <div style="width:100%;height:4px;background-color:#2a2a2a;border-radius:2px;overflow:hidden;">
              <div id="progress-bar" style="height:100%;width:0%;background-color:#4CAF50;transition:width 0.2s ease;"></div>
        </div>
      </div>
      <div id="answers-container" style="max-height:350px;overflow-y:auto;padding-right:5px;"></div>
      <div style="display:none;justify-content:space-between;margin-top:10px;">
            <label style="display:flex;align-items:center;font-size:12px;color:#999;">
          <input type="checkbox" id="auto-answer" checked style="margin-right:5px;"> Auto-jawab
        </label>
            <label style="display:flex;align-items:center;font-size:12px;color:#999;">
          <input type="checkbox" id="auto-next" checked style="margin-right:5px;"> Auto-next
        </label>
      </div>
    `
        document
          .getElementById('auto-answer')
          ?.addEventListener('change', (event) => {
            if (event.target.checked) {
              sequentiallyAnswerAllQuestions()
            } else {
              cleanupActiveRun()
            }
          })
      }

      const progressText = document.getElementById('progress-text')
      const progressBar = document.getElementById('progress-bar')
      const answersContainer = document.getElementById('answers-container')

      if (!isFirstRun) {
        questionData.forEach((data, questionId) => {
          if (!document.querySelector(`[data-question-id="${questionId}"]`)) {
            const questionItem = createQuestionElement(data)
            answersContainer.appendChild(questionItem)
          }
        })
      }

      let newQuestionsFound = false
      let answeredQuestions = 0

      // Gather all answers in parallel
      const pendingQuestions = []
      for (let i = 0; i < quizData.data.length; i++) {
        const question = quizData.data[i]
        if (processedQuestions.has(question.id)) {
          if (
            questionData.has(question.id) &&
            questionData.get(question.id).answer
          ) {
            answeredQuestions++
          }
          continue
        }

        newQuestionsFound = true
        processedQuestions.add(question.id)

        const progress = Math.round(((i + 1) / quizData.data.length) * 100)
        progressBar.style.width = `${progress}%`
        progressText.textContent = `Mencari jawaban ${i + 1} dari ${
          quizData.data.length
        }`

        const questionItem = document.createElement('div')
        questionItem.dataset.questionId = question.id
        questionItem.style =
          'padding:8px 12px;margin-bottom:8px;border-radius:6px;background-color:#2a2a2a;position:relative;border-left:3px solid #333;transition:all 0.2s ease;'
        questionItem.innerHTML = `<small>${
          i + 1
        }. <span style="color:#ffcc5c;">Mencari jawaban...</span></small>`
        answersContainer.appendChild(questionItem)

        const title = cleanText(question.judul || '')
        const desc = cleanText(question.deskripsi || '')
        let fullQuestion = title ? `${title}\n\n` : ''
        fullQuestion += desc ? `${desc}` : ''

        const options = (question.list_jawaban || []).map((j) =>
          cleanText(j.jawaban)
        )

        if (options.length === 0) {
          questionItem.innerHTML = `<small>${
            i + 1
          }. <span style="color:#ff6b6b;">Tidak ada pilihan</span></small>`
          continue
        }

        pendingQuestions.push({
          question: fullQuestion,
          options: options,
          questionId: question.id,
          index: i,
          questionItem: questionItem,
        })
      }

      // Process all pending questions in parallel
      if (pendingQuestions.length > 0) {
        const results = await Promise.all(
          pendingQuestions.map(
            async ({ question, options, questionId, index, questionItem }) => {
              let result = await askGemini(question, options, questionId, index)
              if (!result.letter) {
                result = await fallbackAnswerExtractor(
                  question,
                  options,
                  questionId,
                  index
                )
              }
              return { ...result, questionId, index, questionItem }
            }
          )
        )

        // Update UI with all results
        results.forEach(
          ({ letter, explanation, questionId, index, questionItem }) => {
            questionData.set(questionId, {
              id: questionId,
              number: index + 1,
              question: pendingQuestions.find(
                (q) => q.questionId === questionId
              ).question,
              options: pendingQuestions.find((q) => q.questionId === questionId)
                .options,
              answer: letter,
              explanation: explanation,
              index: index,
            })

            updateQuestionElement(questionItem, questionData.get(questionId))
            if (letter) answeredQuestions++
          }
        )
      }

      // Update progress and start answering if all answers are found
      if (answeredQuestions === quizData.data.length && !allQuestionsAnswered) {
        allQuestionsAnswered = true
        stopFetchPolling()
        progressText.textContent =
          '✅ Semua jawaban ditemukan! Mulai menjawab...'
        progressText.style.color = '#4CAF50'

        // Automatically start answering questions
        if (document.getElementById('auto-answer')?.checked) {
          trackTimeout(() => sequentiallyAnswerAllQuestions(), 100)
        }
      } else {
        progressBar.style.width = '100%'
        const progressPercent = Math.round(
          (answeredQuestions / quizData.data.length) * 100
        )
        progressText.textContent = `${progressPercent}% (${answeredQuestions}/${quizData.data.length}) jawaban ditemukan`
        progressText.style.color = newQuestionsFound ? '#4CAF50' : '#aaa'
      }
    }

    function createQuestionElement(data) {
      const questionItem = document.createElement('div')
      questionItem.dataset.questionId = data.id
      questionItem.style =
        'padding:8px 12px;margin-bottom:8px;border-radius:6px;background-color:#2a2a2a;position:relative;border-left:3px solid #333;transition:all 0.2s ease;'

      updateQuestionElement(questionItem, data)
      return questionItem
    }

    function updateQuestionElement(element, data) {
      const answer = data.answer

      if (answer) {
        const answerIndex = answer.charCodeAt(0) - 97
        const answerText = data.options[answerIndex] || 'Opsi tidak valid'

        element.style.borderLeftColor = '#4CAF50'
        element.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <div style="flex-grow:1;overflow:hidden;">
              <span style="font-weight:500;color:#fff;">${
                data.number
              }. <span style="color:#4CAF50;font-weight:bold;">${answer.toUpperCase()}</span></span>
              <span style="color:#999;margin-left:6px;overflow:hidden;text-overflow:ellipsis;max-width:100%;display:inline-block;vertical-align:middle;">${escapeHtml(
                answerText.substring(0, 40)
              )}${answerText.length > 40 ? '...' : ''}</span>
            </div>
            <div style="display:none;align-items:center;">
              <button class="apply-answer" data-index="${
                data.index
              }" data-letter="${answer}" style="margin-right:5px;padding:2px 5px;background:#4CAF50;border:none;border-radius:3px;color:white;font-size:10px;cursor:pointer;">Pilih</button>
              <div class="info-button" style="width:18px;height:18px;border-radius:50%;background:#333;color:#999;display:flex;align-items:center;justify-content:center;cursor:pointer;font-size:10px;transition:all 0.2s;">i</div>
            </div>
          </div>
        `

        const applyButton = element.querySelector('.apply-answer')
        applyButton.addEventListener('click', () => {
          const index = parseInt(applyButton.dataset.index)
          const letter = applyButton.dataset.letter
          if (
            selectRadioAnswer(index, letter) &&
            document.getElementById('auto-next')?.checked
          ) {
            trackTimeout(() => clickNextButton(), 500)
          }
        })

        const infoButton = element.querySelector('.info-button')
        infoButton.addEventListener('mouseenter', () => {
          element.style.backgroundColor = '#333'
          element.querySelector('.info-button').style.backgroundColor =
            '#4CAF50'
          element.querySelector('.info-button').style.color = '#fff'

          const tooltip = document.createElement('div')
          tooltip.className = 'q-tooltip explanation-tooltip'
          tooltip.style =
            'position:absolute;left:105%;top:0;transform:translateX(0);width:350px;padding:12px;background:#2a2a2a;border:1px solid #333;border-radius:6px;box-shadow:0 3px 8px rgba(0,0,0,0.3);z-index:10001;font-size:12px;white-space:pre-wrap;max-height:400px;overflow-y:auto;line-height:1.4;'

          tooltip.innerHTML = `
            <div style="margin-bottom:8px;font-weight:500;color:#4CAF50;">Pertanyaan:</div>
            <div style="margin-bottom:10px;color:#fff;">${escapeHtml(
              data.question
            )}</div>
            <div style="margin-bottom:8px;font-weight:500;color:#4CAF50;">Pilihan:</div>
            <div style="margin-bottom:10px;color:#fff;">
              ${data.options
                .map(
                  (opt, idx) =>
                    `<div style="${
                      answer === String.fromCharCode(97 + idx)
                        ? 'color:#4CAF50;font-weight:500;'
                        : 'color:#999;'
                    }">${String.fromCharCode(97 + idx)}. ${escapeHtml(opt)}</div>`
                )
                .join('')}
            </div>
            <div style="margin-bottom:8px;font-weight:500;color:#4CAF50;">Penjelasan:</div>
            <div style="color:#999;">${escapeHtml(data.explanation).replace(
              /\n/g,
              '<br>'
            )}</div>
          `

          document.body.appendChild(tooltip)

          const rect = tooltip.getBoundingClientRect()
          if (rect.right > window.innerWidth) {
            tooltip.style.left = 'auto'
            tooltip.style.right = '105%'
            tooltip.style.transform = 'translateX(0)'
          }

          if (rect.bottom > window.innerHeight) {
            const overflow = rect.bottom - window.innerHeight
            tooltip.style.top = `${Math.max(0, rect.top - overflow - 20)}px`
            tooltip.style.transform = 'translateX(0)'
          }
        })

        infoButton.addEventListener('mouseleave', () => {
          element.style.backgroundColor = '#2a2a2a'
          element.querySelector('.info-button').style.backgroundColor = '#333'
          element.querySelector('.info-button').style.color = '#999'
          const tooltip = document.querySelector('.explanation-tooltip')
          if (tooltip) tooltip.remove()
        })
      } else {
        element.style.borderLeftColor = '#f44336'
        element.innerHTML = `<div style="color:#fff;">${data.number}. <span style="color:#f44336;font-weight:500;">Error</span></div>`
      }
    }

    await fetchAndProcess()

    // Set a faster check interval for updates until quiz finishes
    if (!quizStopped && !allQuestionsAnswered) {
      fetchPollInterval = setInterval(fetchAndProcess, 1000)
    }

    // Modify autoStartQuiz to be more aggressive
    async function autoStartQuiz() {
      if (quizStopped || window.location.href !== initialQuizUrl) return
      // Reduce initial wait time
      await new Promise((resolve) => trackTimeout(resolve, 100))
      if (quizStopped || window.location.href !== initialQuizUrl) return

      const scheduleReload = () => {
        trackTimeout(() => {
          if (!quizStopped && window.location.href === initialQuizUrl) {
            window.location.reload()
          }
        }, 50000)
      }

      // Check immediately first
      const initialStartButton = document.querySelector(
        'button.MuiButtonBase-root.MuiButton-root.MuiButton-contained.MuiButton-containedPrimary'
      )

      if (
        initialStartButton &&
        initialStartButton.textContent.includes('Mulai Quiz')
      ) {
        console.log('Mulai Quiz button already present, clicking...')
        initialStartButton.click()
        scheduleReload()
        return
      }

      // Create a more aggressive observer for the start button
      const startObserver = trackObserver(
        new MutationObserver(() => {
          if (quizStopped || window.location.href !== initialQuizUrl) {
            disconnectObserver(startObserver)
            return
          }
          const startButton = document.querySelector(
            'button.MuiButtonBase-root.MuiButton-root.MuiButton-contained.MuiButton-containedPrimary'
          )

          if (startButton && startButton.textContent.includes('Mulai Quiz')) {
            console.log('Found Mulai Quiz button, clicking...')
            startButton.click()
            disconnectObserver(startObserver)
            scheduleReload()
          }
        })
      )

      startObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
      })
    }

    // Add function to auto-click the "Ya" button (now only for the first appearance)
    function setupAutoConfirm() {
      if (quizStopped || window.location.href !== initialQuizUrl) return
      let hasClickedFirst = false

      const tryClickFirstConfirm = (obs) => {
        try {
          const confirmButton = document
            .querySelector(
              'button.MuiButtonBase-root.MuiButton-root.MuiButton-outlined.MuiButton-outlinedPrimary svg[data-testid="ThumbUpOffAltRoundedIcon"]'
            )
            ?.closest('button')

          if (confirmButton && !hasClickedFirst) {
            console.log("Found first confirmation dialog, clicking 'Ya'...")
            confirmButton.click()
            hasClickedFirst = true
            if (obs) disconnectObserver(obs)
            return true
          }
        } catch (error) {
          console.debug('Selector check in progress...')
        }
        return false
      }

      if (tryClickFirstConfirm(null)) return

      const observer = trackObserver(
        new MutationObserver(() => {
          if (quizStopped || window.location.href !== initialQuizUrl) {
            disconnectObserver(observer)
            return
          }
          tryClickFirstConfirm(observer)
        })
      )

      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: false,
        characterData: false,
      })
    }

    // Start both auto-start and auto-confirm processes
    autoStartQuiz()
    setupAutoConfirm()
  } catch (error) {
    const errorMsg = document.createElement('div')
    errorMsg.style =
      'position:fixed;top:20px;left:50%;transform:translateX(-50%);background:#2a2a2a;color:#fff;padding:12px 20px;border-radius:6px;box-shadow:0 3px 15px rgba(0,0,0,0.3);z-index:10000;font-family:system-ui;border:1px solid #333;'
    errorMsg.innerHTML = `<div style="display:flex;align-items:center;gap:10px;"><span style="color:#f44336;">❌</span><span>${escapeHtml(error.message)}</span></div>`
    document.body.appendChild(errorMsg)

    setTimeout(() => {
      errorMsg.style.opacity = '0'
      errorMsg.style.transition = 'opacity 0.5s ease'
      setTimeout(() => errorMsg.remove(), 500)
    }, 5000)
  }
})()
