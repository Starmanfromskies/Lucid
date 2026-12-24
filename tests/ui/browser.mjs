// The browser for every UI test. Never the installed Chrome or Edge on a PC that someone uses: there each
// launch with a new profile counts as a failed Windows sign-in, and ten within ten minutes lock the account.
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

function headlessShell() {
  const folder =
    process.platform === 'win32'
      ? join(process.env.LOCALAPPDATA ?? '', 'ms-playwright')
      : join(homedir(), '.cache/ms-playwright')
  const revision = (name) => Number(name.split('-').pop())
  return (existsSync(folder) ? readdirSync(folder) : [])
    .filter((name) => name.startsWith('chromium_headless_shell-'))
    .sort((a, b) => revision(b) - revision(a))
    .flatMap((name) => [
      join(folder, name, 'chrome-headless-shell-win64/chrome-headless-shell.exe'),
      join(folder, name, 'chrome-headless-shell-linux64/chrome-headless-shell'),
    ])
}

export const executablePath = [
  process.env.DRIFTCALL_BROWSER,
  ...headlessShell(),
  // A build machine has nobody to lock out.
  process.env.CI && 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  process.env.CI && 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((path) => path && existsSync(path))
if (!executablePath)
  throw Error(
    'Run "npx playwright-core install chromium-headless-shell", or set DRIFTCALL_BROWSER to a Chromium executable.',
  )
