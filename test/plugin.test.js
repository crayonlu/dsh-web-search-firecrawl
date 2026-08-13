import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import * as plugin from '../src/index.js'
import { FIRECRAWL_PROVIDER_ID } from '../src/provider.js'

describe('plugin contract', () => {
  it('exports the loader contract (name/inject/Config/apply)', () => {
    assert.equal(plugin.name, 'web-search-firecrawl')
    assert.deepEqual(plugin.inject, ['web'])
    assert.equal(typeof plugin.apply, 'function')
    assert.ok(plugin.Config !== undefined)
  })

  it('registers the provider into ctx.web on apply', () => {
    let registered
    const ctx = {
      web: { registerSearchProvider: (provider) => { registered = provider } },
      get: () => undefined,
    }
    plugin.apply(ctx, { apiKey: 'fc-test' })
    assert.ok(registered instanceof plugin.FirecrawlSearchProvider)
    assert.equal(registered.id, FIRECRAWL_PROVIDER_ID)
    assert.equal(registered.available(), true)
  })
})
