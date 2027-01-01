import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, ExternalLink, Eye, EyeOff, LockKeyhole, UserCheck, UserPlus } from 'lucide-react'
import { Clearwave } from './Clearwave'
import { openSignInLink, refuseSession, signIn } from './secure/password'
import { SignInWave } from './SignInWave'
import './sign-in.css'

// Accounts are made and passwords are reset on the website. The app only signs in.
export const signUpPage = 'https://lucidapp.ir/signup'
export const forgotPage = 'https://lucidapp.ir/forgot'

function Frame({ children }: { children: ReactNode }) {
  return (
    <main className="auth">
      <section className="art">
        <div className="wordmark">
          <Clearwave size={34} />
          lucid
          <span className="beta-badge">Beta</span>
        </div>
        <SignInWave />
        <div className="headline">
          Your people.
          <br />
          <em>One call away.</em>
        </div>
      </section>
      <section className="access">{children}</section>
    </main>
  )
}

// The saved sign-in is encrypted with a key from the desktop keyring, and that keyring is still locked.
export function KeyringLocked({ skip }: { skip: () => void }) {
  return (
    <Frame>
      <div className="keyring">
        <span className="access-icon">
          <LockKeyhole aria-hidden />
        </span>
        <h1>Unlock your keyring</h1>
        <p role="status">
          Your system keyring is locked, and it holds your Lucid sign-in. Enter your keyring password in the
          system prompt and Lucid opens by itself.
        </p>
        <button type="button" className="primary" onClick={skip}>
          Sign in with password
          <ArrowRight size={18} />
        </button>
      </div>
    </Frame>
  )
}

/** `invite` exists only on the PC that sets up a new host. Its first account is made here. */
export function SignIn({ invite, login }: { invite: string; login: (token: string) => Promise<void> }) {
  const setup = !!invite
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [show, toggle] = useState(false),
    // The browser has the sign-up page, or it did not open.
    [away, setAway] = useState<'' | 'opened' | 'failed'>(''),
    // The same for the page that resets a password.
    [reset, setReset] = useState<'' | 'opened' | 'failed'>(''),
    // The account behind a link from the website. Any page can open such a link, so its name is asked first.
    [offer, setOffer] = useState<{ token: string; username: string }>()
  const username = useRef<HTMLInputElement>(null)
  useEffect(() => {
    let gone = false
    const look = async () => {
      const code = await window.drift.signInCode?.()
      if (!code) return
      setError('')
      setBusy(true)
      try {
        const found = await openSignInLink(code)
        if (gone) return void refuseSession(found.token)
        setOffer(found)
      } catch (e) {
        if (!gone) setError((e as Error).message)
      } finally {
        if (!gone) setBusy(false)
      }
    }
    void look()
    const stop = window.drift.onSignInLink?.(() => void look())
    return () => {
      gone = true
      stop?.()
    }
  }, [])
  async function accept(token: string) {
    setBusy(true)
    try {
      await login(token)
    } catch (e) {
      setOffer(undefined)
      setError((e as Error).message)
      setBusy(false)
    }
  }
  async function signUp() {
    try {
      await window.drift.open(signUpPage)
      setAway('opened')
      username.current?.focus()
    } catch {
      setAway('failed')
    }
  }
  async function forgot() {
    setError('')
    try {
      await window.drift.open(forgotPage)
      setReset('opened')
    } catch {
      setReset('failed')
    }
  }
  if (offer)
    return (
      <Frame>
        <div className="keyring" role="dialog" aria-labelledby="offer-title" aria-describedby="offer-text">
          <span className="access-icon">
            <UserCheck aria-hidden />
          </span>
          <h1 id="offer-title">Your account is ready</h1>
          <p id="offer-text">
            Sign in to Lucid as <b>{offer.username}</b>? Continue only if you just made this account.
          </p>
          <button type="button" className="primary" disabled={busy} onClick={() => accept(offer.token)}>
            {busy ? 'Connecting…' : 'Sign in as ' + offer.username}
            <ArrowRight size={18} />
          </button>
          <button
            type="button"
            className="refuse"
            disabled={busy}
            onClick={() => {
              void refuseSession(offer.token)
              setOffer(undefined)
            }}
          >
            This is not my account
          </button>
        </div>
      </Frame>
    )
  return (
    <Frame>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          const fields = Object.fromEntries(new FormData(e.currentTarget))
          setError('')
          setBusy(true)
          try {
            await login(await signIn(fields as Parameters<typeof signIn>[0], setup))
          } catch (e) {
            setError((e as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        <h1>{setup ? 'Set up this host' : 'Welcome back'}</h1>
        <p>{setup ? 'The first account owns the first server.' : 'Sign in to pick up where you left off.'}</p>
        <label>
          Username
          <input
            ref={username}
            name="username"
            placeholder={setup ? 'Choose a username' : 'Your username'}
            autoComplete="username"
            spellCheck={false}
            minLength={2}
            maxLength={32}
            required
          />
        </label>
        <label>
          Password
          <div className="pass">
            <input
              name="password"
              type={show ? 'text' : 'password'}
              placeholder={setup ? 'At least 10 characters' : 'Your password'}
              autoComplete={setup ? 'new-password' : 'current-password'}
              minLength={8}
              required
            />
            <button
              type="button"
              className="tool"
              aria-label="Show or hide password"
              onClick={() => toggle(!show)}
            >
              {show ? <EyeOff /> : <Eye />}
            </button>
          </div>
        </label>
        {!setup && (
          <div className="forgot">
            <span role="status">
              {reset === 'opened'
                ? 'Set it in your browser, then sign in.'
                : reset === 'failed'
                  ? 'Your browser did not open. Go to lucidapp.ir/forgot.'
                  : ''}
            </span>
            <button type="button" onClick={forgot}>
              {reset ? 'Open again' : 'Forgot password?'}
            </button>
          </div>
        )}
        {setup && <input type="hidden" name="invite" value={invite} />}
        {error && <p role="alert">{error}</p>}
        <button disabled={busy} className="primary">
          {busy ? 'Connecting…' : setup ? 'Create account' : 'Sign in'}
          <ArrowRight size={18} />
        </button>
        {!setup && (
          <div className="sign-up">
            <span className="access-icon">
              <UserPlus aria-hidden />
            </span>
            <div role="status">
              <b>{away === 'opened' ? 'Continue in your browser' : 'New to Lucid?'}</b>
              <small>
                {away === 'opened'
                  ? 'When your account is ready, sign in here.'
                  : away === 'failed'
                    ? 'Your browser did not open. Go to lucidapp.ir/signup.'
                    : 'Make an account on lucidapp.ir.'}
              </small>
            </div>
            <button type="button" onClick={signUp}>
              {away ? 'Open again' : 'Sign up'}
              <ExternalLink aria-hidden />
            </button>
          </div>
        )}
      </form>
    </Frame>
  )
}
