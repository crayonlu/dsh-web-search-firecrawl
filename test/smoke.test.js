import assert from 'node:assert/strict'
import { it } from 'node:test'
import {
  FIRECRAWL_PROVIDER_ID,
  FirecrawlSearchProvider,
} from '../src/provider.js'

const apiKey = process.env.FIRECRAWL_API_KEY

it('real Firecrawl v2 search returns portable sources', { skip: apiKey === undefined || apiKey.length === 0 && 'FIRECRAWL_API_KEY is not set' }, async () => {
  const provider = new FirecrawlSearchProvider({
    apiKey,
    baseURL: 'https://api.firecrawl.dev/v2',
    maxResults: 3,
  })
  assert.equal(provider.available(), true)
  const result = await provider.search({ query: 'DeepSeek Harness', maxResults: 3 }, AbortSignal.timeout(60_000))
  assert.ok(result.sources.length > 0, 'expected at least one source')
  assert.ok(result.sources.length <= 3)
  for (const source of result.sources) {
    assert.ok(URL.canParse(source.url), `source url must parse: ${source.url}`)
    assert.ok(source.snippet.length > 0)
  }
  assert.equal(result.truncated, false)
})
