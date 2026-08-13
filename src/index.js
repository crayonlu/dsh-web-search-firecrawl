/**
 * `@crayonlu/dsh-web-search-firecrawl`: registers a Firecrawl-backed
 * `WebSearchProvider` with `ctx.web`. A function/namespace plugin (NOT a
 * default-export service): a search provider does not own the `ctx.web` key —
 * it registers INTO the seam's provider registry.
 *
 * Mount it in a dsh profile patch layer, then point the `web` row at it:
 *
 * ```yaml
 * - insert:
 *   - id: web-search-firecrawl
 *     name: '@crayonlu/dsh-web-search-firecrawl'
 * - id: web
 *   config:
 *     searchProvider: firecrawl
 * ```
 *
 * @module @crayonlu/dsh-web-search-firecrawl
 */

import z from '@deepseek-ai/schemastery'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment'
import {
  FIRECRAWL_DEFAULT_BASE_URL,
  FIRECRAWL_DEFAULT_MAX_RESULTS,
  FIRECRAWL_PROVIDER_ID,
  FirecrawlSearchProvider,
} from './provider.js'

export {
  FIRECRAWL_DEFAULT_BASE_URL,
  FIRECRAWL_DEFAULT_MAX_RESULTS,
  FIRECRAWL_PROVIDER_ID,
  FirecrawlSearchProvider,
} from './provider.js'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'web-search-firecrawl'

/** The web seam this provider registers into. */
export const inject = ['web']

const DEFAULT_API_KEY_ENV = 'FIRECRAWL_API_KEY'

/** Plugin config (all optional — `apply` fills env-var and constant defaults). */
export const Config = z.object({
  /** Literal Firecrawl API key; prefer {@link Config.apiKeyEnv} so no secret enters configuration files. */
  apiKey: z.string().role('secret'),
  /** Credential reference resolved per search through `ctx.credentials`; defaults to `FIRECRAWL_API_KEY`. */
  apiKeyEnv: z.string().role('credential-ref').default(DEFAULT_API_KEY_ENV),
  /** Firecrawl v2 endpoint base; `/search` is appended. Defaults to the public API. */
  baseURL: z.string().default(FIRECRAWL_DEFAULT_BASE_URL),
  /** Default result count when a request carries no `maxResults`. Defaults to 5. */
  maxResults: z.number().step(1).min(1).default(FIRECRAWL_DEFAULT_MAX_RESULTS),
})

/** Register the Firecrawl search provider with `ctx.web`. */
export function apply(ctx, config) {
  const apiKeyEnv = credentialRef(config.apiKeyEnv ?? DEFAULT_API_KEY_ENV)
  const literalApiKey = typeof config.apiKey === 'string' && config.apiKey.length > 0
    ? config.apiKey
    : undefined
  const resolveApiKey = async () => {
    const credentials = ctx.get('credentials')
    if (credentials !== undefined) {
      const hit = await credentials.resolve(apiKeyEnv)
      if (hit !== undefined && hit.value.length > 0) return hit.value
    }
    // Without the seam the environment is the whole credential plane.
    const ambient = launchEnvironmentOf(ctx).get(apiKeyEnv)
    return ambient !== undefined && ambient.value.length > 0 ? ambient.value : undefined
  }
  ctx.web.registerSearchProvider(new FirecrawlSearchProvider({
    ...(literalApiKey === undefined ? {} : { apiKey: literalApiKey }),
    resolveApiKey,
    apiKeyEnv,
    baseURL: config.baseURL ?? FIRECRAWL_DEFAULT_BASE_URL,
    maxResults: config.maxResults ?? FIRECRAWL_DEFAULT_MAX_RESULTS,
  }))
}
