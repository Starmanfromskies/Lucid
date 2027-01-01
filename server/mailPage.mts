// The mails of Lucid: a welcome after the sign-up, and the ones with a code, for a new account, a forgotten password or a new address: plain text, and the same as a page in the look of lucidapp.ir.
// Mail programs know neither style sheets nor web fonts, so this is tables with inline styles.
// The picture is drawn with table cells: Gmail shows a picture inside a mail as an attachment, and one on a
// server would tell when the mail is opened.

const words = {
  fa: {
    dir: 'rtl',
    signup: {
      title: 'کد ساخت حساب شما',
      lead: 'این کد را در صفحه‌ی ثبت‌نام وارد کنید.',
      ignore: 'اگر شما ثبت‌نام نکرده‌اید، این ایمیل را نادیده بگیرید. بدون این کد حسابی ساخته نمی‌شود.',
    },
    reset: {
      title: 'رمز عبور تازه بسازید',
      lead: 'این کد را در صفحه‌ی فراموشی رمز وارد کنید.',
      note: 'گفتگوهای رمزنگاری‌شده‌ی قبلی با کلید بازیابی شما باز می‌شوند. آن را دم دست داشته باشید.',
      ignore: 'اگر شما این را نخواسته‌اید، این ایمیل را نادیده بگیرید. بدون این کد رمز شما عوض نمی‌شود.',
    },
    email: {
      title: 'ایمیل خود را تأیید کنید',
      lead: 'این کد را در صفحه‌ی افزودن ایمیل وارد کنید.',
      ignore: 'اگر شما این را نخواسته‌اید، این ایمیل را نادیده بگیرید. بدون این کد چیزی عوض نمی‌شود.',
    },
    time: 'تا ۱۰ دقیقه کار می‌کند.',
    safe: 'این کد را به هیچ‌کس ندهید. تیم لوسید هم آن را از شما نمی‌خواهد.',
    foot: 'این ایمیل خودکار فرستاده شده است.',
    font: "Vazirmatn,'Segoe UI',Tahoma,Arial,sans-serif",
    url: 'https://lucidapp.ir',
  },
  en: {
    dir: 'ltr',
    signup: {
      title: 'Your code for a new account',
      lead: 'Enter this code on the Lucid sign-up page.',
      ignore: 'If you did not sign up, ignore this email. No account is made without this code.',
    },
    reset: {
      title: 'Choose a new password',
      lead: 'Enter this code on the forgotten password page.',
      note: 'Your recovery key opens your earlier encrypted chats. Keep it at hand.',
      ignore:
        'If you did not ask for this, ignore this email. Your password stays the same without this code.',
    },
    email: {
      title: 'Confirm your email address',
      lead: 'Enter this code on the page where you add your email.',
      ignore: 'If you did not ask for this, ignore this email. Nothing changes without this code.',
    },
    time: 'It works for 10 minutes.',
    safe: 'Do not give this code to anyone. The Lucid team never asks for it.',
    foot: 'This email was sent automatically.',
    font: "Inter,'Segoe UI',Helvetica,Arial,sans-serif",
    url: 'https://lucidapp.ir/?lang=en',
  },
}

// Gmail, Android and iPhone find a code only in an English sentence like these, with the code in one piece
// and close to the word. So the subject, the preview and the label are English in the Persian mail too.
const names = { signup: 'verification code', reset: 'password reset code', email: 'verification code' }
export type MailKind = keyof typeof names

const bar = (width: number, height: number, color: string, gap: number) =>
  `<td valign="middle" style="padding:0 ${gap}px"><div style="width:${width}px;height:${height}px;border-radius:${width}px;background:${color};font-size:0;line-height:0"></div></td>`
const row = (cells: string) =>
  `<table role="presentation" align="center" dir="ltr" cellpadding="0" cellspacing="0" border="0"><tr>${cells}</tr></table>`
/** A voice that gets quiet, as height and color from the mark outwards. */
const voice: [number, string][] = [
  [50, '#a3da60'],
  [32, '#93c359'],
  [14, '#83ac52'],
  [38, '#73954a'],
  [28, '#637e43'],
  [16, '#53673b'],
  [22, '#435034'],
  [10, '#353d2e'],
  [6, '#2b2f2b'],
]
const side = voice.map(([height, color]) => bar(5, height, color, 3))
const mark = [44, 26, 36, 18].map((height) => bar(7, height, '#101114', 2)).join('')
/** The Lucid mark with a voice running out of it to both sides. */
const picture = row(
  side.toReversed().join('') +
    `<td style="padding:0 8px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="76" height="76" align="center" valign="middle" bgcolor="#b5f369" style="width:76px;height:76px;border-radius:18px;background:#b5f369">${row(mark)}</td></tr></table></td>` +
    side.join(''),
)

type Words = { dir: string; font: string; foot: string; url: string }
const table = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"'
const cellOf = (font: string) => (padding: string, style: string, inside: string) =>
  `<tr><td align="center" style="padding:${padding};font-family:${font};${style}">${inside}</td></tr>`
const line = `<tr><td style="padding:28px 28px 0"><table ${table}><tr><td height="1" bgcolor="#2a2b31" style="height:1px;line-height:1px;font-size:1px;background:#2a2b31">&nbsp;</td></tr></table></td></tr>`

/** The frame of every mail: the preview line, the picture, the rows of this mail and the sender. */
const frame = (lang: string, w: Words, title: string, preview: string, rows: string) => `<!doctype html>
<html lang="${lang}" dir="${w.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background:#101114">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${preview}</div>
<table ${table} dir="${w.dir}" bgcolor="#101114" style="background:#101114"><tr><td align="center" style="padding:32px 12px">
<table ${table} bgcolor="#16171b" style="max-width:560px;background:#16171b;border:1px solid #2a2b31;border-radius:24px;border-collapse:separate;overflow:hidden">
<tr><td align="center" style="padding:44px 0 28px">${picture}</td></tr>
${rows}
</table>
<table ${table} style="max-width:560px">
${cellOf(w.font)('20px 28px 0', 'font-size:13px;line-height:1.8;color:#8b8e98', `${w.foot}<br><a href="${w.url}" style="color:#b5f369;text-decoration:none" dir="ltr">lucidapp.ir</a>`)}
</table>
</td></tr></table>
</body>
</html>
`

/** `code` is six digits made by the core; nothing from a visitor goes into the page. */
export function mailPage(lang: unknown, code: string, kind: MailKind = 'signup') {
  const name = lang === 'en' ? 'en' : 'fa'
  const w = { note: '', ...words[name], ...words[name][kind] }
  const label = `Lucid ${names[kind]}`
  const sentence = `Your ${label} is ${code}.`
  const text =
    [sentence, w.title, code, w.lead + '\n' + w.time, w.note, w.safe, w.ignore, 'lucidapp.ir']
      .filter(Boolean)
      .join('\n\n') + '\n'
  const cell = cellOf(w.font)
  const rows = `${cell('12px 28px 0', 'font-size:26px;line-height:1.5;font-weight:700;color:#f1f2f5', w.title)}
${cell('6px 28px 0', 'font-size:16px;line-height:1.8;color:#a3a5af', w.lead)}
<tr><td align="center" style="padding:24px 12px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td dir="ltr" align="center" bgcolor="#101114" style="padding:14px 22px 16px;background:#101114;border:1px solid #3a3b43;border-radius:16px;font-family:Arial,sans-serif"><div style="font-size:13px;line-height:1.6;color:#a3a5af">${label}</div><div style="padding-left:10px;font-family:Consolas,'SF Mono',Menlo,'Courier New',monospace;font-size:38px;line-height:1.3;font-weight:700;letter-spacing:10px;white-space:nowrap;color:#b5f369;-webkit-user-select:all;user-select:all">${code}</div></td>
</tr></table></td></tr>
${cell('12px 28px 0', 'font-size:14px;line-height:1.8;color:#a3a5af', w.time)}
${line}
${w.note && cell('20px 28px 0', 'font-size:14px;line-height:1.9;color:#f1f2f5', w.note)}
${cell(w.note ? '6px 28px 0' : '20px 28px 0', 'font-size:14px;line-height:1.9;color:#f1f2f5', w.safe)}
${cell('6px 28px 30px', 'font-size:14px;line-height:1.9;color:#a3a5af', w.ignore)}`
  const html = frame(name, w, w.title, `${sentence} ${w.lead} ${w.time}`, rows)
  return { subject: `${code} is your ${label}`, text, html }
}

const welcome = {
  fa: {
    title: 'به خانواده‌ی لوسید خوش آمدید',
    lead: 'ثبت‌نام شما کامل شد و حسابتان آماده است. خوشحالیم که کنار ما هستید.',
    name: 'نام کاربری شما',
    steps: [
      'لوسید را روی ویندوز یا لینوکس نصب کنید.',
      'با همین نام کاربری و رمز عبورتان وارد شوید.',
      'دوستانتان را پیدا کنید و با هم وارد یک اتاق صوتی شوید.',
    ],
    get: 'دانلود لوسید',
    forgot: 'اگر روزی رمز عبورتان را فراموش کردید، با همین ایمیل رمز تازه بسازید:',
    safe: 'تیم لوسید هیچ‌وقت رمز عبور شما را نمی‌پرسد.',
  },
  en: {
    title: 'Welcome to the Lucid family',
    lead: 'Your sign-up is complete and your account is ready. We are glad to have you.',
    name: 'Your username',
    steps: [
      'Install Lucid on Windows or Linux.',
      'Sign in with this username and your password.',
      'Find your friends and join a voice room together.',
    ],
    get: 'Download Lucid',
    forgot: 'If you ever forget your password, this email lets you choose a new one:',
    safe: 'The Lucid team never asks for your password.',
  },
}

/** The mail after a sign-up. `username` has only letters A–Z, digits, dots, dashes and underscores. */
export function welcomePage(lang: unknown, username: string) {
  const name = lang === 'en' ? 'en' : 'fa'
  const w = { ...words[name], ...welcome[name] }
  const query = name === 'en' ? '?lang=en' : ''
  const [download, forgot] = ['/' + query + '#download', '/forgot' + query].map(
    (path) => 'https://lucidapp.ir' + path,
  )
  const number = (i: number) => (name === 'fa' ? '۱۲۳'[i] : String(i + 1))
  const text =
    [
      w.title,
      w.lead,
      w.name + ': ' + username,
      w.steps.map((step, i) => number(i) + '. ' + step).join('\n'),
      w.get + ': ' + download,
      w.forgot + ' ' + forgot,
      w.safe,
    ].join('\n\n') + '\n'
  const cell = cellOf(w.font)
  const steps = w.steps
    .map(
      (step, i) =>
        `<tr><td width="30" valign="top" style="padding:6px 0;font-family:${w.font};font-size:16px;line-height:1.8;font-weight:700;color:#b5f369">${number(i)}</td><td valign="top" style="padding:6px 0;font-family:${w.font};font-size:16px;line-height:1.8;color:#f1f2f5">${step}</td></tr>`,
    )
    .join('')
  const rows = `${cell('12px 28px 0', 'font-size:26px;line-height:1.5;font-weight:700;color:#f1f2f5', w.title)}
${cell('6px 28px 0', 'font-size:16px;line-height:1.8;color:#a3a5af', w.lead)}
<tr><td align="center" style="padding:24px 12px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td align="center" bgcolor="#101114" style="padding:12px 24px 14px;background:#101114;border:1px solid #3a3b43;border-radius:16px;font-family:${w.font}"><div style="font-size:13px;line-height:1.6;color:#a3a5af">${w.name}</div><div dir="ltr" style="font-size:20px;line-height:1.5;font-weight:700;word-break:break-all;color:#b5f369">${username}</div></td>
</tr></table></td></tr>
<tr><td style="padding:22px 28px 0"><table ${table} dir="${w.dir}">${steps}</table></td></tr>
<tr><td align="center" style="padding:22px 28px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#b5f369" style="border-radius:12px;background:#b5f369"><a href="${download}" style="display:inline-block;padding:13px 34px;font-family:${w.font};font-size:16px;line-height:1.5;font-weight:700;color:#101114;text-decoration:none">${w.get}</a></td></tr></table></td></tr>
${line}
${cell('20px 28px 0', 'font-size:14px;line-height:1.9;color:#a3a5af', `${w.forgot}<br><a href="${forgot}" dir="ltr" style="color:#b5f369;text-decoration:none">lucidapp.ir/forgot</a>`)}
${cell('6px 28px 30px', 'font-size:14px;line-height:1.9;color:#f1f2f5', w.safe)}`
  return { subject: w.title, text, html: frame(name, w, w.title, w.lead, rows) }
}
