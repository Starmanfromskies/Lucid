// The account page of lucidapp.ir. The password goes to the worker beside this file and nowhere else.
// The website server gets the username, the email address, the code from the mail and the proof, see
// account in serve.mjs.
;(() => {
  const VERSION = '20270102c'
  const $ = (id) => document.getElementById(id)
  const $$ = (s) => [...document.querySelectorAll(s)]

  const en = {
    sections: 'Sections',
    privacy: 'Privacy',
    features: 'Features',
    download: 'Download',
    faq: 'FAQ',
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
    renewTitle: 'Choose a new password',
    which: 'Which account is it for?',
    newPass: 'New password',
    newAgain: 'New password again',
    againNote: 'Type the same password once more',
    renewNote:
      'Your earlier chats stay open on a PC where you have opened them before. Another device needs your recovery key.',
    forgot: 'I forgot my password',
    addEmail: 'Add an email to my older account',
    doneTitle: 'Your account is ready',
    open: 'Open Lucid',
    get: 'Download Lucid',
    inTitle: 'You sign in inside the app',
    inText:
      'Open Lucid on Windows or Linux and enter your username and password. This also opens your chats on that PC.',
  }
  // The headline of each task: a quiet line, a large one and what to do.
  const heads = {
    fa: {
      signup: [
        'یک حساب <b>لوسید</b> بسازید',
        'جایتان خالی است',
        'حساب را اینجا می‌سازید و با همان وارد برنامه می‌شوید.',
      ],
      done: ['به خانواده‌ی <b>لوسید</b>', 'خوش آمدید', 'حالا برنامه را باز کنید و دوستانتان را پیدا کنید.'],
      login: ['دوباره به <b>لوسید</b> بیایید', 'دوستانتان منتظرند', 'حساب دارید؟ فقط برنامه را باز کنید.'],
      forgot: [
        'رمز عبور یادتان رفته؟',
        'یکی تازه بسازید',
        'ایمیل حسابتان را بنویسید و با یک کد، رمز تازه بسازید.',
      ],
      email: [
        'اگر روزی رمزتان یادتان برود',
        'ایمیل راه برگشت است',
        'یک ایمیل به حسابتان اضافه کنید تا بتوانید با آن رمز تازه بسازید.',
      ],
    },
    en: {
      signup: [
        'Create a <b>Lucid</b> account',
        'Your seat is waiting',
        'You create the account here and sign in to the app with it.',
      ],
      done: [
        'You are in the <b>Lucid</b> family',
        'Welcome aboard',
        'Now open the app and find your friends.',
      ],
      login: [
        'Come back to <b>Lucid</b>',
        'Friends are waiting',
        'Already have an account? Just open the app.',
      ],
      forgot: [
        'Forgot your password?',
        'Choose a new one',
        'Enter the email of your account and use a code to choose a new password.',
      ],
      email: [
        'If you ever forget your password',
        'Email gets you back',
        'Add an email to your account, so you can choose a new password with it.',
      ],
    },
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
      password: 'نام کاربری یا رمز عبور درست نیست.',
      old: 'اول یک بار با همین حساب در نسخه‌ی تازه‌ی لوسید وارد شوید و بعد اینجا ایمیل اضافه کنید.',
      noPass: 'رمز عبور این حساب را وارد کنید.',
      change: 'تغییر رمز عبور',
      changing: 'در حال تغییر رمز…',
      differ: 'این دو رمز یکی نیستند.',
      same: 'هر دو رمز یکی هستند.',
      levels: ['ضعیف', 'متوسط', 'خوب', 'قوی'],
      forgot: {
        page: 'رمز عبور تازه بسازید',
        'email-note': 'همان ایمیلی که قبلاً روی حسابتان ثبت کرده‌اید',
        note: 'ایمیلی روی حسابتان ندارید؟ اگر رمز فعلی را می‌دانید، از بخش ورود می‌توانید اضافه‌اش کنید.',
        'code-text': 'اگر حسابی با این ایمیل ساخته باشید، کدش همین حالا در راه است:',
        'done-title': 'رمز عبور شما عوض شد',
        'done-text':
          'همه‌ی دستگاه‌ها از حساب خارج شدند. اول روی کامپیوتری که گفتگوهایتان باز بود با رمز جدید وارد شوید؛ بعد از آن روی دستگاه‌های دیگر هم با همین رمز باز می‌شوند.',
        finish: 'ادامه',
        working: 'در حال بررسی کد…',
      },
      email: {
        page: 'به حسابتان ایمیل اضافه کنید',
        'password-label': 'رمز عبور فعلی',
        'password-note': 'همان رمزی که با آن وارد لوسید می‌شوید',
        note: 'اگر حساب شما از قبل ایمیل دارد، ایمیل جدید جای آن را می‌گیرد. رمز عبور از مرورگر شما خارج نمی‌شود.',
        'done-title': 'ایمیل شما ثبت شد',
        'done-text': 'از این به بعد می‌توانید با این ایمیل رمز عبور تازه بسازید.',
        finish: 'ثبت ایمیل',
        working: 'در حال ثبت ایمیل…',
      },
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
      password: 'The username or password is not correct.',
      old: 'Sign in once with this account in the current version of Lucid, then add your email here.',
      noPass: 'Enter the password of this account.',
      change: 'Change password',
      changing: 'Changing your password…',
      differ: 'These two passwords are different.',
      same: 'Both passwords are the same.',
      levels: ['Weak', 'Fair', 'Good', 'Strong'],
      forgot: {
        page: 'Choose a new password',
        'email-note': 'The one you stored with your account',
        note: 'No email on your account? If you know your current password, you can add one under Sign in.',
        'code-text': 'If you have an account with this email, its code is already on the way:',
        'done-title': 'Your password has changed',
        'done-text':
          'All your devices were signed out. Sign in first on a computer where your chats were open. After that they open on your other devices with the new password too.',
        finish: 'Continue',
        working: 'Checking the code…',
      },
      email: {
        page: 'Add an email to your account',
        'password-label': 'Current password',
        'password-note': 'The one you use to sign in to Lucid',
        note: 'If your account already has an email, the new one replaces it. Your password does not leave your browser.',
        'done-title': 'Your email is saved',
        'done-text': 'You can now use it to choose a new password.',
        finish: 'Save email',
        working: 'Saving your email…',
      },
    },
  }

  const fa = {}
  for (const el of $$('[data-i18n]')) fa[el.dataset.i18n] ??= el.innerHTML.trim()
  for (const el of $$('[data-i18n-attr]'))
    fa[el.dataset.i18nAttr.split('=')[1]] = el.getAttribute('aria-label')
  const valueOf = (el) =>
    el.tagName === 'TITLE' ? 'textContent' : el.tagName === 'LINK' ? 'href' : 'content'
  const metas = $$('head [data-en]').map((el) => ({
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
  const first = $('first')
  const second = $('second')
  const inputs = [username, email, password, code, first, second]
  const problems = { username: '', email: '', password: '', code: '', first: '', second: '', form: '' }
  let busy = false
  // The address that has a code, once the first step is done.
  let sentTo = ''
  let againAt = 0
  let made = false
  // The accounts of the address after the code for a forgotten password, and the one to change.
  let accounts = []
  let chosen = ''
  // Opens the app signed in. The code in it works once and for 15 minutes.
  let link = ''
  const modeNow = () => /^\/(login|forgot|email)/.exec(location.pathname)?.[1] ?? 'signup'
  let mode = modeNow()

  function draw() {
    const texts = lang === 'fa' ? fa : en
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr'
    for (const el of $$('[data-i18n]')) el.innerHTML = texts[el.dataset.i18n]
    for (const el of $$('[data-i18n-attr]'))
      el.setAttribute('aria-label', texts[el.dataset.i18nAttr.split('=')[1]])
    for (const head of metas) head.el[valueOf(head.el)] = head[lang]
    // The texts of this task, by the id of the element they belong to.
    const task = T[lang][mode]
    for (const key in task) if (key !== 'working' && key !== 'page') $(key).textContent = task[key]
    const [small, big, lead] = heads[lang][made && mode === 'signup' ? 'done' : mode]
    $('title').innerHTML = small
    $('title-big').textContent = big
    $('lead').textContent = lead
    drawSeat()
    drawCode()
    if (mode !== 'signup')
      document.title = (task?.page ?? texts.login) + ' | ' + (lang === 'fa' ? 'لوسید' : 'Lucid')
    password.autocomplete = mode === 'email' ? 'current-password' : 'new-password'
    $('lang').textContent = T[lang].other
    $('lang').lang = lang === 'fa' ? 'en' : 'fa'
    for (const button of $$('[data-show]'))
      if ($(button.dataset.show).type === 'text') button.textContent = T[lang].hide
    $('submit').textContent = T[lang][busy ? 'sending' : 'next']
    $('finish').textContent = busy ? (task ?? T[lang]).working : (task?.finish ?? T[lang].create)
    $('sent-to').textContent = sentTo
    drawAgain()
    $('change').textContent = T[lang][busy ? 'changing' : 'change']
    $('username-field').hidden = $('password-field').hidden = mode === 'forgot'
    drawAccounts()

    for (const { id: field } of inputs) {
      const note = $(field + '-note')
      const problem = problems[field]
      $(field).setAttribute('aria-invalid', String(!!problem))
      note.classList.toggle('bad', !!problem)
      if (problem) note.textContent = T[lang][problem]
    }
    drawStrength()
    for (const id of ['error', 'confirm-error', 'renew-error']) {
      $(id).hidden = !problems.form
      $(id).textContent = problems.form && T[lang][problems.form]
    }

    form.hidden = mode === 'login' || made || !!sentTo
    $('confirm').hidden = mode === 'login' || made || !sentTo || accounts.length > 0
    $('renew').hidden = made || !accounts.length
    if (!task) $('done-text').textContent = T[lang][link ? 'opening' : 'manual']
    $('done-get').hidden = !!task
    $('open').hidden = !link
    if (link) $('open').href = link
    else $('open').removeAttribute('href')
    $('done').hidden = mode === 'login' || !made
    $('signin').hidden = mode !== 'login'
    for (const tab of $$('#tabs a')) {
      if (tab.dataset.mode === (mode === 'signup' ? mode : 'login')) tab.setAttribute('aria-current', 'page')
      else tab.removeAttribute('aria-current')
    }
  }

  // The circle of friends from the front page. One seat is free until a username is typed.
  const friend = (at, far, size, color, delay, name) => `
    <g transform="rotate(${at})">
      <g class="mate${name ? '' : ' seat'}" style="--c: ${color}; --d: ${delay}s">
        <path class="mate-string" d="M0 ${-far + size}V-88" /><path class="mate-beam" d="M0 ${-far + size}V-88" />
        <g transform="translate(0 ${-far}) rotate(${-at})"><g class="orbit-upright"><g class="mate-face">
          <circle class="mate-ring" r="${size + 6}" /><circle class="mate-dot" r="${size}" />
          <circle class="gloss" r="${size}" fill="url(#gloss)" />
          ${name ? '' : `<circle class="seat-free" r="${size}" />`}<text${name ? '' : ' id="seat"'}>${name}</text>
        </g></g></g>
      </g>
    </g>`
  $('orbit').innerHTML = `
    <defs>
      <radialGradient id="glow"><stop offset="0" stop-color="#b5f369" stop-opacity="0.26" /><stop offset="1" stop-color="#b5f369" stop-opacity="0" /></radialGradient>
      <radialGradient id="gloss" cx="0.35" cy="0.22" r="0.85"><stop offset="0" stop-color="#fff" stop-opacity="0.5" /><stop offset="0.45" stop-color="#fff" stop-opacity="0" /><stop offset="1" stop-color="#000" stop-opacity="0.28" /></radialGradient>
    </defs>
    <g transform="translate(250 250)">
      <circle r="190" fill="url(#glow)" /><circle class="orbit-path" r="205" /><circle class="orbit-path" r="132" />
      <circle class="orbit-hub" r="82" />
      <g class="orbit-spin" style="--t: 80s">
        ${friend(20, 205, 29, '#e58c5a', -12, 'S')}${friend(110, 205, 29, '#6aa8e8', -4, 'A')}
        ${friend(200, 205, 33, '#b5f369', 0, '')}${friend(290, 205, 29, '#c48de0', -2, 'M')}
      </g>
      <g class="orbit-spin orbit-back" style="--t: 40s">
        ${friend(65, 132, 22, '#e6c07b', -10, 'K')}${friend(245, 132, 22, '#f08fa6', -6, 'R')}
      </g>
      <g class="orbit-core"><svg class="orbit-mark" x="-50" y="-50" width="100" height="100" viewBox="0 0 100 100">${document.querySelector('.brand-mark').innerHTML}</svg></g>
    </g>`
  function drawSeat() {
    const initial = /[a-z0-9]/i.exec(mode === 'forgot' ? chosen : username.value)?.[0].toUpperCase()
    const free = mode === 'signup' && !made && !initial
    $('orbit').dataset.seat = free ? 'free' : made || mode === 'login' ? 'in' : 'named'
    $('seat').textContent = free ? '+' : (initial ?? (lang === 'fa' ? 'شما' : 'You'))
    $('seat').classList.toggle('word', !free && !initial)
  }
  const still = matchMedia('(hover: none), (prefers-reduced-motion: reduce)')
  addEventListener(
    'pointermove',
    (e) => {
      if (still.matches) return
      const [x, y] = [e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5]
      $('orbit').style.transform = `perspective(900px) rotateX(${-y * 20}deg) rotateY(${x * 20}deg)`
    },
    { passive: true },
  )
  function drawAccounts() {
    $('account').hidden = accounts.length !== 1
    $('accounts').hidden = accounts.length < 2
    $('account').querySelector('b').textContent = chosen
    const list = $('accounts').querySelector('div')
    if (list.childElementCount === accounts.length) return
    list.replaceChildren(
      ...accounts.map((name) => {
        const [label, input] = [document.createElement('label'), document.createElement('input')]
        Object.assign(input, { type: 'radio', name: 'account', checked: name === chosen })
        input.addEventListener('change', () => {
          chosen = name
          draw()
        })
        label.append(input, name)
        return label
      }),
    )
  }
  /** From 1, easy to guess, to 4. Repeated and neighboring characters such as aaa or 123 add nothing. */
  function strength(name, value) {
    if (passwordProblem(name, value)) return 1
    const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^\w]|_/, /[^\x00-\x7f]/]
    const sizes = [26, 26, 10, 20, 30]
    const pool = kinds.reduce((sum, kind, i) => sum + (kind.test(value) ? sizes[i] : 0), 0)
    const chars = [...value].map((char) => char.codePointAt(0))
    const useful = chars.filter((char, i) => !i || Math.abs(char - chars[i - 1]) > 1).length
    const bits = useful * Math.log2(pool)
    return bits < 50 ? 2 : bits < 75 ? 3 : 4
  }
  function drawStrength() {
    for (const input of [password, first, second]) {
      const meter = $(input.id + '-meter')
      meter.hidden = !input.value || (input === password && mode === 'email')
      if (meter.hidden) continue
      const level = strength(input === password ? nameNow() : chosen, input.value)
      meter.dataset.level = level
      const word = meter.querySelector('b')
      if (word.textContent !== T[lang].levels[level - 1]) word.textContent = T[lang].levels[level - 1]
    }
    const note = $('second-note')
    const same = !!second.value && second.value === first.value
    note.classList.toggle('good', same)
    if (!problems.second) note.textContent = same ? T[lang].same : (lang === 'fa' ? fa : en).againNote
  }
  function drawCode() {
    const typed = code.value.slice(0, 6)
    $$('#cells i').forEach((cell, i) => {
      cell.textContent = typed[i] ?? ''
      cell.classList.toggle('full', i < typed.length)
      cell.classList.toggle('next', i === Math.min(typed.length, 5))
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
    const known = ['taken', 'limit', 'invalid', 'code', 'wait', 'mail', 'password', 'old']
    throw known.includes(result.error) ? result.error : 'down'
  }

  const nameNow = () => username.value.trim()
  async function sendCode() {
    const address = email.value.trim()
    await ask('email-code', {
      email: address,
      lang,
      ...(mode === 'forgot' ? { purpose: 'reset' } : { username: nameNow() }),
      ...(mode === 'email' && { purpose: 'email', proof: await proofOf(nameNow(), password.value) }),
    })
    sentTo = address
    againAt = Date.now() + 60000
  }
  async function create() {
    const proof = await proofOf(nameNow(), password.value)
    const result = await ask(mode === 'email' ? 'email' : 'register', {
      username: nameNow(),
      email: sentTo,
      emailCode: code.value,
      proof,
      lang,
    })
    link = result.code ? 'lucid://signin?code=' + encodeURIComponent(result.code) : ''
    finished(nameNow())
  }
  /** The accounts that the code opens. */
  async function findAccounts() {
    const { usernames } = await ask('reset-code', { email: sentTo, emailCode: code.value })
    if (!usernames?.length) throw 'code'
    accounts = usernames
    chosen = usernames[0]
  }
  async function renew() {
    const proof = await proofOf(chosen, first.value)
    await ask('reset', { username: chosen, email: sentTo, emailCode: code.value, proof, lang })
    finished(chosen)
  }
  function clear() {
    sentTo = ''
    accounts = []
    for (const input of inputs) if (input !== username && input !== email) input.value = ''
    for (const button of $$('[data-show]')) {
      $(button.dataset.show).type = 'password'
      button.setAttribute('aria-pressed', 'false')
    }
  }
  function finished(name) {
    clear()
    made = true
    $('made').textContent = name
  }

  /** Runs one step with the fields locked and shows what went wrong. */
  async function run(step) {
    const buttons = [$('submit'), $('finish'), $('back'), $('change')]
    const lock = (on) => {
      busy = on
      for (const input of inputs) input.readOnly = on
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
      } else if (problem === 'password') {
        problems.password = 'password'
        sentTo = ''
      } else if (problem === 'code') {
        problems.code = 'code'
        accounts = []
      } else problems.form = typeof problem === 'string' ? problem : 'device'
    }
    lock(false)
    if (problems.username) username.focus()
    else if (problems.password) password.select()
    else if (problems.code) code.select()
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (busy) return
    const forgot = mode === 'forgot'
    problems.username = forgot ? '' : nameProblem(nameNow())
    problems.email = emailProblem(email.value.trim())
    // The password of an older account may be shorter than today's rule.
    problems.password =
      mode === 'email'
        ? password.value
          ? ''
          : 'noPass'
        : forgot
          ? ''
          : passwordProblem(nameNow(), password.value)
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
    await run(mode === 'forgot' ? findAccounts : create)
    if (accounts.length) return first.focus()
    if (!made) return
    $('done').querySelector('h2').focus()
    if (!link) return
    setTimeout(() => {
      link = ''
      draw()
    }, 14 * 60000)
    location.href = link
  })
  $('renew').addEventListener('submit', async (e) => {
    e.preventDefault()
    if (busy) return
    problems.first = passwordProblem(chosen, first.value)
    problems.second = second.value === first.value ? '' : 'differ'
    const wrong = [first, second].find((input) => problems[input.id])
    if (wrong) {
      draw()
      return wrong.focus()
    }
    await run(renew)
    if (made) $('done').querySelector('h2').focus()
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
  for (const { id: field } of inputs)
    $(field).addEventListener('input', () => {
      if (field === 'code')
        // Persian and Arabic keyboards type their own digits.
        code.value = code.value
          .replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x6f0)
          .replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660)
          .replace(/\D/g, '')
          .slice(0, 6)
      if (field === 'code') drawCode()
      if (field === 'username') drawSeat()
      drawStrength()
      if (!problems[field] && !problems.form) return
      problems[field] = problems.form = ''
      draw()
    })
  for (const button of $$('[data-show]'))
    button.addEventListener('click', () => {
      const input = $(button.dataset.show)
      const shown = input.type === 'password'
      input.type = shown ? 'text' : 'password'
      button.setAttribute('aria-pressed', String(shown))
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
  /** Another task starts empty, but keeps the username. */
  function turn(next) {
    if (mode === next) return
    mode = next
    made = false
    link = chosen = ''
    clear()
    for (const key in problems) problems[key] = ''
  }
  document.addEventListener('click', (e) => {
    const tab = e.target.closest('a[data-mode]')
    if (!tab || e.ctrlKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    if (busy || tab.dataset.mode === mode) return
    turn(tab.dataset.mode)
    history.pushState(null, '', tab.href)
    draw()
  })
  addEventListener('popstate', () => {
    turn(modeNow())
    draw()
  })
  draw()
})()
