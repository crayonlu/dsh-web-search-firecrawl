import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import {
  FIRECRAWL_DEFAULT_BASE_URL,
  FirecrawlSearchProvider,
  mapFirecrawlResponse,
} from '../src/provider.js'
import { WebError } from '@deepseek-ai/dsh-web'

const KEY = 'fc-test-key'

/** @type {string | undefined} */
let lastUrl
/** @type {RequestInit | undefined} */
let lastInit
/** @type {unknown} */
let nextBody

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

beforeEach(() => {
  nextBody = undefined
  globalThis.fetch = async (url, init) => {
    lastUrl = String(url)
    lastInit = init
    if (typeof nextBody === 'function') return nextBody()
    return jsonResponse(200, nextBody ?? { data: { web: [] } })
  }
})

afterEach(() => {
  globalThis.fetch = undefined
})

function provider(overrides = {}) {
  return new FirecrawlSearchProvider({
    apiKey: KEY,
    baseURL: FIRECRAWL_DEFAULT_BASE_URL,
    maxResults: 5,
    ...overrides,
  })
}

describe('FirecrawlSearchProvider', () => {
  it('registers under the stable provider id', () => {
    assert.equal(provider().id, 'firecrawl')
  })

  it('is available with a key, a parseable base URL, and a positive maxResults', () => {
    assert.equal(provider().available(), true)
    assert.equal(provider({ apiKey: '' }).available(), false)
    assert.equal(provider({ baseURL: 'not a url' }).available(), false)
    assert.equal(provider({ maxResults: 0 }).available(), false)
  })

  it('is available when a key resolver exists even without a literal key', () => {
    assert.equal(provider({ apiKey: undefined, resolveApiKey: async () => KEY }).available(), true)
  })

  it('sends the query, bearer key, and limit to POST /search on the v2 base', async () => {
    nextBody = { data: { web: [] } }
    await provider().search({ query: 'hello world' })
    assert.equal(lastUrl, `${FIRECRAWL_DEFAULT_BASE_URL}/search`)
    assert.equal(lastInit?.method, 'POST')
    assert.equal(lastInit?.headers['authorization'], `Bearer ${KEY}`)
    assert.equal(lastInit?.headers['content-type'], 'application/json')
    assert.equal(lastInit?.redirect, 'error')
    assert.deepEqual(JSON.parse(String(lastInit?.body)), { query: 'hello world', limit: 5 })
  })

  it('prefers a per-request maxResults over the configured default', async () => {
    await provider().search({ query: 'q', maxResults: 3 })
    assert.equal(JSON.parse(String(lastInit?.body)).limit, 3)
  })

  it('maps data.web entries to sources, dropping snippet-less entries, and omits content', async () => {
    nextBody = {
      success: true,
      data: {
        web: [
          { url: 'https://a.example', title: 'Title A', description: 'desc a', position: 1 },
          { url: 'https://b.example', description: 'desc b' },
          { url: 'https://c.example', description: '   ' },
          {},
        ],
      },
    }
    const result = await provider().search({ query: 'q' })
    assert.equal(result.content, undefined)
    assert.equal(result.truncated, false)
    assert.deepEqual(result.sources, [
      { url: 'https://a.example', title: 'Title A', snippet: 'desc a' },
      { url: 'https://b.example', snippet: 'desc b' },
    ])
  })

  it('maps a non-OK response with an error field to WEB_PROVIDER_ERROR', async () => {
    nextBody = () => jsonResponse(402, { success: false, error: 'Payment required' })
    await assert.rejects(
      () => provider().search({ query: 'q' }),
      (error) => error instanceof WebError
        && error.code === 'WEB_PROVIDER_ERROR'
        && error.message === 'Payment required',
    )
  })

  it('falls back to the HTTP status when the error body is unreadable', async () => {
    nextBody = () => new Response('gateway boom', { status: 502 })
    await assert.rejects(
      () => provider().search({ query: 'q' }),
      (error) => error instanceof WebError
        && error.code === 'WEB_PROVIDER_ERROR'
        && error.message === 'Firecrawl API error (HTTP 502)',
    )
  })

  it('surfaces a missing key as WEB_MISSING_CREDENTIAL before any network call', async () => {
    const seen = { fetched: false }
    globalThis.fetch = async () => { seen.fetched = true; return jsonResponse(200, {}) }
    await assert.rejects(
      () => provider({ apiKey: undefined, resolveApiKey: async () => undefined }).search({ query: 'q' }),
      (error) => error instanceof WebError && error.code === 'WEB_MISSING_CREDENTIAL',
    )
    assert.equal(seen.fetched, false)
  })

  it('maps an abort to WEB_ABORTED', async () => {
    globalThis.fetch = async () => { throw new DOMException('aborted', 'AbortError') }
    await assert.rejects(
      () => provider().search({ query: 'q' }),
      (error) => error instanceof WebError && error.code === 'WEB_ABORTED',
    )
  })

  it('maps an unprocessable success body to WEB_PROVIDER_ERROR', async () => {
    nextBody = () => new Response('not json', { status: 200 })
    await assert.rejects(
      () => provider().search({ query: 'q' }),
      (error) => error instanceof WebError && error.code === 'WEB_PROVIDER_ERROR',
    )
  })
})

describe('mapFirecrawlResponse', () => {
  it('tolerates a missing envelope and a missing web array', () => {
    assert.deepEqual(mapFirecrawlResponse({}), { sources: [], truncated: false })
    assert.deepEqual(mapFirecrawlResponse(null), { sources: [], truncated: false })
    assert.deepEqual(mapFirecrawlResponse({ data: {} }), { sources: [], truncated: false })
  })
})
