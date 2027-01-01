// The account page of lucidapp.ir. The password goes to the worker beside this file and nowhere else.
// The website server gets the username, the email address, the code from the mail and the proof, see
// account in serve.mjs.
;(() => {
  const VERSION = '20270101e'
  const $ = (id) => document.getElementById(id)
  const $$ = (s) => [...document.querySelectorAll(s)]

  const en = {
    title: 'Create your Lucid account',
    lead: 'You create the account here and sign in to the app with it.',
    way1: 'Enter a username, email and password',
    way2: '<a href="/#download">Download and install Lucid</a>',
    way3: 'Open the app and sign in with this account',
    tabs: 'Account',
    signup: 'Sign up',
    login: 'Sign in',
    name: 'Username',
    nameNote: '2 to 32 letters A–Z, numbers, dots, dashes or underscores',
    email: 'Email',
    emailNote: 'Stored with your account. Other members never see it',
    pass: 'Password',
    passNote: 'At least 10 characters. Three or four random words work well',
    show: 'Show',
    codeTitle: 'Enter the code from your email',
    codeText: 'We sent a code of 6 digits to',
    code: 'Code',
    codeNote: 'It works for 10 minutes. Look in your spam folder too',
    back: 'Change email',
    note: 'Your password does not leave your browser, and it will open your chats later. Keep it somewhere safe.',
    doneTitle: 'Your account is ready',
    open: 'Open Lucid',
    get: 'Download Lucid',
    inTitle: 'You sign in inside the app',
    inText:
      'Open Lucid on Windows or Linux and enter your username and password. This also opens your chats on that PC.',
  }
  const T = {
    fa: {
      next: 'ادامه',
      sending: 'در حال فرستادن کد…',
      create: 'ساخت حساب',
      again: 'ارسال دوباره‌ی کد',
      againIn: (s) => 'ارسال دوباره تا ' + String(s).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]) + ' ثانیه‌ی دیگر',
      badCode: 'کد ۶ رقمی را کامل وارد کنید.',
      code: 'این کد درست نیست یا زمانش گذشته است.',
      wait: 'کمی صبر کنید و بعد دوباره کد بگیرید.',
      mail: 'الان ایمیل فرستاده نشد. نشانی را بررسی کنید یا کمی بعد دوباره امتحان کنید.',
      hide: 'پنهان',
      opening:
        'لوسید باز می‌شود و شما را وارد می‌کند. اگر باز نشد، خودتان آن را باز یا نصب کنید و با همین نام کاربری و رمز عبور وارد شوید.',
      manual: 'لوسید را باز کنید و با همین نام کاربری و رمز عبور وارد شوید.',
      working: 'در حال ساخت حساب…',
      badName: 'نام کاربری باید ۲ تا ۳۲ نویسه و فقط با حروف انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد.',
      badEmail: 'نشانی ایمیل را درست وارد کنید؛ مثل name@example.com',
      short: 'رمز عبور باید دست‌کم ۱۰ نویسه باشد.',
      long: 'رمز عبور باید حداکثر ۲۵۶ نویسه باشد.',
      easy: 'این رمز راحت حدس زده می‌شود. سه یا چهار کلمه‌ی بی‌ربط انتخاب کنید.',
      taken: 'این نام کاربری قبلاً گرفته شده است. نام دیگری انتخاب کنید.',
      limit: 'از این شبکه درخواست‌های زیادی آمده است. کمی بعد دوباره امتحان کنید.',
      invalid: 'حساب ساخته نشد. نام کاربری و ایمیل را بررسی کنید.',
      down: 'الان ارتباط با سرور برقرار نشد. کمی بعد دوباره امتحان کنید.',
      device: 'مرورگر شما نتوانست رمز عبور را آماده کند. مرورگر دیگری را امتحان کنید.',
      other: 'English',
    },
    en: {
      next: 'Continue',
      sending: 'Sending the code…',
      create: 'Create account',
      again: 'Send the code again',
      againIn: (s) => 'Send again in ' + s + ' seconds',
      badCode: 'Enter all 6 digits.',
      code: 'This code is wrong or has expired.',
      wait: 'Wait a little before you ask for another code.',
      mail: 'The email could not be sent. Check the address or try again in a moment.',
      hide: 'Hide',
      opening:
        'Lucid opens and signs you in. If it does not open, start or install it yourself and sign in with this username and password.',
      manual: 'Open Lucid and sign in with this username and password.',
      working: 'Creating your account…',
      badName: 'Use 2 to 32 letters A–Z, numbers, dots, dashes or underscores.',
      badEmail: 'Enter a valid email address, like name@example.com.',
      short: 'Use at least 10 characters.',
      long: 'Use at most 256 characters.',
      easy: 'This password is easy to guess. Try three or four random words.',
      taken: 'This username is taken. Choose another one.',
      limit: 'There were too many requests from this network. Try again later.',
      invalid: 'The account was not created. Check your username and email.',
      down: 'The server could not be reached. Try again in a moment.',
      device: 'Your browser could not prepare the password. Try another browser.',
      other: 'فارسی',
    },
  }

  const fa = {}
  for (const el of $$('[data-i18n]')) fa[el.dataset.i18n] ??= el.innerHTML.trim()
  for (const el of $$('[data-i18n-attr]'))
    fa[el.dataset.i18nAttr.split('=')[1]] = el.getAttribute('aria-label')
  const valueOf = (el) =>
    el.tagName === 'TITLE' ? 'textContent' : el.tagName === 'LINK' ? 'href' : 'content'
  const heads = $$('head [data-en]').map((el) => ({
    el,
    fa: el.dataset.fa ?? el[valueOf(el)],
    en: el.dataset.en,
  }))

  let lang = 'fa'
  try {
    const asked = new URLSearchParams(location.search).get('lang')
    lang =
      asked === 'en' || asked === 'fa' ? asked : localStorage.getItem('lucid-lang') === 'en' ? 'en' : 'fa'
  } catch {}

  const form = $('form')
  const username = $('username')
  const email = $('email')
  const password = $('password')
  const code = $('code')
  const problems = { username: '', email: '', password: '', code: '', form: '' }
  let busy = false
  // The address that has a code, once the first step is done.
  let sentTo = ''
  let againAt = 0
  let made = false
  // Opens the app signed in. The code in it works once and for 15 minutes.
  let link = ''
  let mode = location.pathname.startsWith('/login') ? 'login' : 'signup'

  function draw() {
    const texts = lang === 'fa' ? fa : en
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr'
    for (const el of $$('[data-i18n]')) el.innerHTML = texts[el.dataset.i18n]
    for (const el of $$('[data-i18n-attr]'))
      el.setAttribute('aria-label', texts[el.dataset.i18nAttr.split('=')[1]])
    for (const head of heads) head.el[valueOf(head.el)] = head[lang]
    if (mode === 'login') document.title = texts.login + ' | ' + (lang === 'fa' ? 'لوسید' : 'Lucid')
    $$('.way i').forEach((el, i) => (el.textContent = lang === 'fa' ? '۱۲۳'[i] : i + 1))
    $('lang').textContent = T[lang].other
    $('lang').lang = lang === 'fa' ? 'en' : 'fa'
    if (password.type === 'text') $('show').textContent = T[lang].hide
    $('submit').textContent = T[lang][busy ? 'sending' : 'next']
    $('finish').textContent = T[lang][busy ? 'working' : 'create']
    $('sent-to').textContent = sentTo
    drawAgain()

    for (const field of ['username', 'email', 'password', 'code']) {
      const note = $(field + '-note')
      const problem = problems[field]
      $(field).setAttribute('aria-invalid', String(!!problem))
      note.classList.toggle('bad', !!problem)
      if (problem) note.textContent = T[lang][problem]
    }
    for (const id of ['error', 'confirm-error']) {
      $(id).hidden = !problems.form
      $(id).textContent = problems.form && T[lang][problems.form]
    }

    form.hidden = mode !== 'signup' || made || !!sentTo
    $('confirm').hidden = mode !== 'signup' || made || !sentTo
    $('done-text').textContent = T[lang][link ? 'opening' : 'manual']
    $('open').hidden = !link
    if (link) $('open').href = link
    else $('open').removeAttribute('href')
    $('done').hidden = mode !== 'signup' || !made
    $('signin').hidden = mode !== 'login'
    for (const tab of $$('#tabs a')) {
      if (tab.dataset.mode === mode) tab.setAttribute('aria-current', 'page')
      else tab.removeAttribute('aria-current')
    }
    const now = mode === 'login' ? 2 : made ? 1 : 0
    $$('.way li').forEach((step, i) => {
      step.classList.toggle('now', i === now)
      step.classList.toggle('done', i < now)
    })
  }

  function drawAgain() {
    const left = Math.ceil((againAt - Date.now()) / 1000)
    $('resend').disabled = busy || left > 0
    $('resend').textContent = left > 0 ? T[lang].againIn(left) : T[lang].again
  }
  setInterval(() => sentTo && !made && drawAgain(), 1000)

  // The same rules as passwordProblem in src/secure/password.ts.
  const COMMON =
    /^(?:(?:password|passw0rd|qwerty|asdf|zxcv|iloveyou|letmein|welcome|admin|lucid|abc|123)[\w!@#$.]{0,6})+$/i
  function passwordProblem(name, value) {
    if (value.length < 10) return 'short'
    if (value.length > 256) return 'long'
    name = name.toLowerCase()
    return new Set(value.toLowerCase()).size < 5 ||
      /^\d+$/.test(value) ||
      COMMON.test(value) ||
      (name.length > 2 && value.toLowerCase().replace(name, '').length < 6)
      ? 'easy'
      : ''
  }
  const nameProblem = (name) => (/^[a-zA-Z0-9._-]{2,32}$/.test(name) ? '' : 'badName')

  const emailProblem = (value) =>
    value.length <= 254 &&
    /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.)+[A-Za-z0-9-]{2,63}$/.test(value)
      ? ''
      : 'badEmail'

  function proofOf(name, value) {
    return new Promise((resolve, reject) => {
      const worker = new Worker('/assets/password-proof.js?v=' + VERSION)
      const end = (error, proof) => {
        worker.terminate()
        if (proof) resolve(proof)
        else reject(error)
      }
      worker.onmessage = ({ data }) => end('device', data.proof)
      worker.onerror = () => end('device')
      worker.postMessage({ username: name, password: value })
    })
  }

  /** Resolves with the answer of the website, or throws the name of a text above. */
  async function ask(action, body) {
    let answer
    try {
      answer = await fetch('/api/' + action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        credentials: 'omit',
      })
    } catch {
      throw 'down'
    }
    const result = await answer.json().catch(() => ({}))
    if (answer.ok) return result
    const known = ['taken', 'limit', 'invalid', 'code', 'wait', 'mail']
    throw known.includes(result.error) ? result.error : 'down'
  }

  const nameNow = () => username.value.trim()
  async function sendCode() {
    const address = email.value.trim()
    await ask('email-code', { username: nameNow(), email: address, lang })
    sentTo = address
    againAt = Date.now() + 60000
  }
  async function create() {
    const proof = await proofOf(nameNow(), password.value)
    const result = await ask('register', { username: nameNow(), email: sentTo, emailCode: code.value, proof })
    made = true
    link = result.code ? 'lucid://signin?code=' + encodeURIComponent(result.code) : ''
    password.value = code.value = ''
    password.type = 'password'
    $('made').textContent = nameNow()
  }

  /** Runs one step with the fields locked and shows what went wrong. */
  async function run(step) {
    const fields = [username, email, password, code]
    const buttons = [$('submit'), $('finish'), $('back')]
    const lock = (on) => {
      busy = on
      for (const field of fields) field.readOnly = on
      for (const button of buttons) button.disabled = on
      draw()
    }
    problems.form = ''
    lock(true)
    try {
      await step()
    } catch (problem) {
      if (problem === 'taken') {
        // The first step asks for another name.
        problems.username = 'taken'
        sentTo = ''
      } else if (problem === 'code') problems.code = 'code'
      else problems.form = typeof problem === 'string' ? problem : 'device'
    }
    lock(false)
    if (problems.username) username.focus()
    else if (problems.code) code.select()
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (busy) return
    problems.username = nameProblem(nameNow())
    problems.email = emailProblem(email.value.trim())
    problems.password = passwordProblem(nameNow(), password.value)
    problems.code = problems.form = ''
    const wrong = ['username', 'email', 'password'].find((field) => problems[field])
    if (wrong) {
      draw()
      return $(wrong).focus()
    }
    await run(sendCode)
    if (sentTo) code.focus()
  })
  $('confirm').addEventListener('submit', async (e) => {
    e.preventDefault()
    if (busy) return
    problems.code = /^\d{6}$/.test(code.value) ? '' : 'badCode'
    if (problems.code) {
      draw()
      return code.focus()
    }
    await run(create)
    if (!made) return
    $('done').querySelector('h2').focus()
    if (!link) return
    setTimeout(() => {
      link = ''
      draw()
    }, 14 * 60000)
    location.href = link
  })
  $('resend').addEventListener('click', async () => {
    if (busy) return
    problems.code = code.value = ''
    await run(sendCode)
    if (sentTo) code.focus()
  })
  $('back').addEventListener('click', () => {
    sentTo = code.value = problems.code = problems.form = ''
    draw()
    email.focus()
  })
  for (const field of ['username', 'email', 'password', 'code'])
    $(field).addEventListener('input', () => {
      if (field === 'code')
        // Persian and Arabic keyboards type their own digits.
        code.value = code.value
          .replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x6f0)
          .replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660)
          .replace(/\D/g, '')
      if (!problems[field] && !problems.form) return
      problems[field] = problems.form = ''
      draw()
    })
  $('show').addEventListener('click', () => {
    const shown = password.type === 'password'
    password.type = shown ? 'text' : 'password'
    $('show').setAttribute('aria-pressed', String(shown))
    draw()
  })
  $('lang').addEventListener('click', () => {
    lang = lang === 'fa' ? 'en' : 'fa'
    try {
      localStorage.setItem('lucid-lang', lang)
    } catch {}
    const address = new URL(location.href)
    address.searchParams.delete('lang')
    history.replaceState(null, '', address)
    draw()
  })
  $('tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('a')
    if (!tab || e.ctrlKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    if (tab.dataset.mode === mode) return
    mode = tab.dataset.mode
    history.pushState(null, '', tab.href)
    draw()
  })
  addEventListener('popstate', () => {
    mode = location.pathname.startsWith('/login') ? 'login' : 'signup'
    draw()
  })
  draw()
})()
