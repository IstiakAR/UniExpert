// The Google redirect URI decides whether sign-in works at all: Google rejects
// any callback that is not registered byte for byte. A deployed build therefore
// always sends the hardcoded production URI in server/config.js, no matter what
// the environment says.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { describe, it } from 'node:test'

const PROD_REDIRECT = 'https://uniexpert.vercel.app/api/auth/google/callback'

const VARS = [
  'APP_ORIGIN',
  'GOOGLE_REDIRECT_URI',
  'VERCEL',
  'VERCEL_URL',
  'VERCEL_PROJECT_PRODUCTION_URL',
  'NODE_ENV',
]

// Config is read once at import time, so each case needs its own process.
function readConfig(overrides) {
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres:///unused',
  }
  for (const name of VARS) delete env[name]
  Object.assign(env, overrides)

  const output = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "const { config } = await import('./server/config.js');" +
        'console.log(JSON.stringify({ origin: config.appOrigin, redirect: config.google.redirectUri }))',
    ],
    { cwd: new URL('..', import.meta.url), env, encoding: 'utf8' },
  )
  return JSON.parse(output.trim().split('\n').pop())
}

describe('Google redirect URI', () => {
  it('defaults to the Vite dev server locally', () => {
    const cfg = readConfig({})
    assert.equal(cfg.origin, 'http://localhost:5173')
    assert.equal(cfg.redirect, 'http://localhost:5173/api/auth/google/callback')
  })

  it('hardcodes the production callback on Vercel', () => {
    const cfg = readConfig({ VERCEL: '1' })
    assert.equal(cfg.origin, 'https://uniexpert.vercel.app')
    assert.equal(cfg.redirect, PROD_REDIRECT)
  })

  it('hardcodes the production callback in production mode', () => {
    const cfg = readConfig({ NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(40) })
    assert.equal(cfg.redirect, PROD_REDIRECT)
  })

  it('ignores a stale localhost GOOGLE_REDIRECT_URI', () => {
    const cfg = readConfig({
      VERCEL: '1',
      GOOGLE_REDIRECT_URI: 'http://localhost:5173/api/auth/google/callback',
    })
    assert.equal(cfg.redirect, PROD_REDIRECT)
  })

  it('ignores a stale APP_ORIGIN', () => {
    const cfg = readConfig({
      VERCEL: '1',
      APP_ORIGIN: 'http://localhost:5173',
      GOOGLE_REDIRECT_URI: 'http://localhost:5173/api/auth/google/callback',
    })
    assert.equal(cfg.origin, 'https://uniexpert.vercel.app')
    assert.equal(cfg.redirect, PROD_REDIRECT)
  })

  it('ignores a different public redirect, so one URI is always used', () => {
    const cfg = readConfig({
      VERCEL: '1',
      GOOGLE_REDIRECT_URI: 'https://example.org/api/auth/google/callback',
    })
    assert.equal(cfg.redirect, PROD_REDIRECT)
  })

  it('keeps an explicit redirect during local development', () => {
    const cfg = readConfig({
      GOOGLE_REDIRECT_URI: 'http://localhost:4000/api/auth/google/callback',
    })
    assert.equal(cfg.redirect, 'http://localhost:4000/api/auth/google/callback')
  })
})
