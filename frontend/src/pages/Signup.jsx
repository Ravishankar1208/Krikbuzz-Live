import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'

function isStrongPassword(password) {
  return (
    password.length >= 8 &&
    new TextEncoder().encode(password).length <= 72 &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  )
}

function getErrorMessage(error, fallback) {
  return error.response?.data?.message || fallback
}

export default function Signup() {
  const { signup, verifySignupOtp, resendSignupOtp } = useAuth()
  const navigate = useNavigate()
  const isDemoOtpBypass =
    import.meta.env.VITE_DEMO_AUTH_BYPASS_OTP === 'true'
  const [step, setStep] = useState('details')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [otp, setOtp] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [isResending, setIsResending] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [expiryMinutes, setExpiryMinutes] = useState(5)
  const [errorMessage, setErrorMessage] = useState('')

  useEffect(() => {
    if (step !== 'verify' || resendCooldown <= 0) return undefined

    const timer = window.setInterval(() => {
      setResendCooldown((remaining) => Math.max(remaining - 1, 0))
    }, 1000)

    return () => window.clearInterval(timer)
  }, [step, resendCooldown > 0])

  async function handleSignupSubmit(event) {
    event.preventDefault()
    setErrorMessage('')

    const normalizedName = name.trim()
    const normalizedEmail = email.trim()
    if (!normalizedName || !normalizedEmail || !password || !confirmPassword) {
      setErrorMessage('Complete all fields to create your account.')
      return
    }

    if (normalizedName.length > 80) {
      setErrorMessage('Name must be 80 characters or fewer.')
      return
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setErrorMessage('Enter a valid email address.')
      return
    }

    if (!isStrongPassword(password)) {
      setErrorMessage(
        'Use 8–72 bytes with uppercase, lowercase, a number, and a symbol.'
      )
      return
    }

    if (password !== confirmPassword) {
      setErrorMessage('Your passwords do not match.')
      return
    }

    setIsLoading(true)
    try {
      const response = await signup({
        name: normalizedName,
        email: normalizedEmail,
        password
      })
      if (response?.token && response?.user) {
        navigate('/', { replace: true })
        return
      }
      if (response?.verificationRequired) {
        setExpiryMinutes(response.expiresInMinutes ?? 5)
        setResendCooldown(response.resendCooldownSeconds ?? 60)
        setOtp('')
        setStep('verify')
      }
    } catch (error) {
      setErrorMessage(
        getErrorMessage(
          error,
          isDemoOtpBypass
            ? 'Unable to create your account. Please try again.'
            : 'Unable to send a verification email. Please try again.'
        )
      )
    } finally {
      setIsLoading(false)
    }
  }

  async function handleVerifySubmit(event) {
    event.preventDefault()
    setErrorMessage('')

    if (!/^\d{6}$/.test(otp)) {
      setErrorMessage('Enter the six-digit code from your email.')
      return
    }

    setIsLoading(true)
    try {
      await verifySignupOtp({ email: email.trim(), otp })
      navigate('/', { replace: true })
    } catch (error) {
      setErrorMessage(
        getErrorMessage(error, 'Unable to verify your email. Please try again.')
      )
    } finally {
      setIsLoading(false)
    }
  }

  async function handleResend() {
    setErrorMessage('')
    setIsResending(true)
    try {
      const response = await resendSignupOtp({ email: email.trim() })
      setExpiryMinutes(response.expiresInMinutes ?? 5)
      setResendCooldown(response.resendCooldownSeconds ?? 60)
      setOtp('')
    } catch (error) {
      const retryAfterSeconds = error.response?.data?.retryAfterSeconds
      if (Number.isInteger(retryAfterSeconds)) {
        setResendCooldown(retryAfterSeconds)
      }
      setErrorMessage(
        getErrorMessage(error, 'Unable to resend the code. Please try again.')
      )
    } finally {
      setIsResending(false)
    }
  }

  function returnToDetails() {
    setErrorMessage('')
    setOtp('')
    setStep('details')
  }

  return (
    <div className="min-h-full bg-slate-50 px-4 py-12 sm:px-6 lg:px-8">
      <section className="mx-auto max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-lg sm:p-9">
        <div className="text-center">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">
            {step === 'details' ? 'Join the community' : 'Email verification'}
          </p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">
            {step === 'details' ? (
              <>Create your <span className="text-emerald-600">Krikbuzz Live</span> account</>
            ) : (
              <>Verify your <span className="text-emerald-600">email</span></>
            )}
          </h1>
          <p className="mt-3 text-sm leading-6 text-slate-500">
            {step === 'details'
              ? 'Join fellow fans and make every matchday yours.'
              : `Enter the six-digit code sent to ${email}. It expires in ${expiryMinutes} minutes.`}
          </p>
        </div>

        {step === 'details' ? (
          <form className="mt-8 space-y-5" onSubmit={handleSignupSubmit} noValidate>
            <div>
              <label htmlFor="signup-name" className="block text-sm font-semibold text-slate-700">
                Name
              </label>
              <input
                id="signup-name"
                aria-describedby={errorMessage ? 'signup-error' : undefined}
                name="name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:ring-4 focus:ring-blue-100"
                placeholder="Your name"
              />
            </div>

            <div>
              <label htmlFor="signup-email" className="block text-sm font-semibold text-slate-700">
                Email address
              </label>
              <input
                id="signup-email"
                aria-describedby={errorMessage ? 'signup-error' : undefined}
                name="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:ring-4 focus:ring-blue-100"
                placeholder="you@example.com"
              />
            </div>

            <div>
              <label htmlFor="signup-password" className="block text-sm font-semibold text-slate-700">
                Password
              </label>
              <div className="mt-2 flex rounded-xl border border-slate-300 focus-within:border-blue-600 focus-within:ring-4 focus-within:ring-blue-100">
                <input
                  id="signup-password"
                  aria-describedby={errorMessage ? 'signup-error' : undefined}
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="min-w-0 flex-1 rounded-l-xl px-4 py-3 text-sm text-slate-900 outline-none placeholder:text-slate-400"
                  placeholder="Create a password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="rounded-r-xl px-4 text-sm font-semibold text-blue-700 hover:text-blue-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Use at least 8 characters, including uppercase, lowercase, a number, and a symbol.
              </p>
            </div>

            <div>
              <label htmlFor="signup-confirm-password" className="block text-sm font-semibold text-slate-700">
                Confirm password
              </label>
              <input
                id="signup-confirm-password"
                aria-describedby={errorMessage ? 'signup-error' : undefined}
                name="confirmPassword"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:ring-4 focus:ring-blue-100"
                placeholder="Re-enter your password"
              />
            </div>

            {errorMessage && (
              <p id="signup-error" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
                {errorMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className="w-full rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isLoading
                ? (isDemoOtpBypass ? 'Creating Account...' : 'Sending code…')
                : (isDemoOtpBypass ? 'Create Account' : 'Send verification code')}
            </button>
          </form>
        ) : (
          <form className="mt-8 space-y-5" onSubmit={handleVerifySubmit} noValidate>
            <div>
              <label htmlFor="signup-otp" className="block text-sm font-semibold text-slate-700">
                Six-digit verification code
              </label>
              <input
                id="signup-otp"
                aria-describedby={errorMessage ? 'signup-error' : undefined}
                name="otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                value={otp}
                onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-center text-lg font-semibold tracking-[0.4em] text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:ring-4 focus:ring-blue-100"
                placeholder="000000"
              />
            </div>

            <p className="text-sm text-slate-500">
              The code expires in {expiryMinutes} minutes. Never share it with anyone.
            </p>

            {errorMessage && (
              <p id="signup-error" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
                {errorMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className="w-full rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isLoading ? 'Verifying…' : 'Verify email'}
            </button>

            <div className="flex flex-col items-center gap-3 text-sm sm:flex-row sm:justify-between">
              <button
                type="button"
                onClick={handleResend}
                disabled={resendCooldown > 0 || isResending}
                className="font-semibold text-blue-700 hover:text-blue-900 disabled:cursor-not-allowed disabled:text-slate-400"
              >
                {isResending
                  ? 'Sending…'
                  : resendCooldown > 0
                    ? `Resend code in ${resendCooldown}s`
                    : 'Resend code'}
              </button>
              <button
                type="button"
                onClick={returnToDetails}
                className="font-semibold text-slate-600 hover:text-slate-900"
              >
                Edit signup details
              </button>
            </div>
          </form>
        )}

        <p className="mt-6 text-center text-sm text-slate-600">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-blue-700 hover:text-blue-900">
            Sign in
          </Link>
        </p>
      </section>
    </div>
  )
}
