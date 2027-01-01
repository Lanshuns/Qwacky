import crypto from 'crypto'
import fs from 'fs'

const CHROME_API = 'https://chromewebstore.googleapis.com'
const CHROME_SCOPE = 'https://www.googleapis.com/auth/chromewebstore'
const AMO_API = 'https://addons.mozilla.org/api/v5'

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

function requireEnv(name) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}

function chromeItem() {
  return `publishers/${requireEnv('CWS_PUBLISHER_ID')}/items/${requireEnv('CHROME_EXTENSION_ID')}`
}

async function chromeToken() {
  const account = JSON.parse(requireEnv('CWS_SERVICE_ACCOUNT_KEY'))
  const now = Math.floor(Date.now() / 1000)
  const claims = { iss: account.client_email, scope: CHROME_SCOPE, aud: account.token_uri, iat: now, exp: now + 600 }
  const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(claims)}`
  const signature = crypto.sign('RSA-SHA256', Buffer.from(unsigned), account.private_key).toString('base64url')

  const response = await fetch(account.token_uri, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`
    })
  })
  const body = await response.json()
  if (!response.ok) throw new Error(`Google sign-in failed: ${body.error_description || body.error}`)
  return body.access_token
}

async function chromeRequest(method, url, body) {
  const headers = { Authorization: `Bearer ${await chromeToken()}` }
  if (body && !Buffer.isBuffer(body)) headers['Content-Type'] = 'application/json'
  const response = await fetch(url, {
    method,
    headers,
    body: Buffer.isBuffer(body) ? body : body && JSON.stringify(body)
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`Chrome Web Store answered ${response.status}: ${text}`)
  return text ? JSON.parse(text) : {}
}

async function chromeStatus() {
  return chromeRequest('GET', `${CHROME_API}/v2/${chromeItem()}:fetchStatus`)
}

async function chromeUpload(zipPath) {
  let result = await chromeRequest('POST', `${CHROME_API}/upload/v2/${chromeItem()}:upload`, fs.readFileSync(zipPath))
  let state = result.uploadState

  for (let attempt = 0; state === 'IN_PROGRESS' && attempt < 30; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 5000))
    result = await chromeStatus()
    state = result.lastAsyncUploadState
  }

  if (state !== 'SUCCEEDED') throw new Error(`Chrome upload ended as ${state}: ${JSON.stringify(result)}`)
  console.log(`Chrome: uploaded ${zipPath}`)
}

async function chromePublish() {
  const result = await chromeRequest('POST', `${CHROME_API}/v2/${chromeItem()}:publish`, {})
  console.log(`Chrome: submitted for review (${result.state || 'ok'})`)
}

async function firefoxCheck() {
  const now = Math.floor(Date.now() / 1000)
  const claims = { iss: requireEnv('WEB_EXT_API_KEY'), jti: crypto.randomUUID(), iat: now, exp: now + 60 }
  const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}`
  const signature = crypto.createHmac('sha256', requireEnv('WEB_EXT_API_SECRET')).update(unsigned).digest('base64url')

  const response = await fetch(`${AMO_API}/accounts/profile/`, {
    headers: { Authorization: `JWT ${unsigned}.${signature}` }
  })
  if (!response.ok) throw new Error(`Firefox Add-ons answered ${response.status}`)
  console.log('Firefox: API key works')
}

async function check() {
  let failed = false
  for (const [name, run] of [['Firefox', firefoxCheck], ['Chrome', chromeStatus]]) {
    try {
      await run()
      if (name === 'Chrome') console.log('Chrome: service account works')
    } catch (error) {
      failed = true
      console.error(`${name}: ${error.message}`)
    }
  }
  if (failed) process.exit(1)
}

const [command, argument] = process.argv.slice(2)
const commands = {
  check,
  'chrome-upload': () => chromeUpload(argument),
  'chrome-publish': chromePublish
}

if (!commands[command]) {
  console.error('Usage: node scripts/stores.mjs <check | chrome-upload <zip> | chrome-publish>')
  process.exit(1)
}

commands[command]().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
