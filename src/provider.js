/**
 * `FirecrawlSearchProvider`: a `WebSearchProvider` backed by the Firecrawl v2
 * search API (`POST /search`). Maps `data.web[]` to portable sources
 * (`url`/`title`/`description` as snippet), drops entries without a snippet,
 * and omits `content` because the search endpoint returns no generated answer.
 * The web seam owns the final `maxResults` truncation.
 * @module @crayonlu/dsh-web-search-firecrawl/provider
 */

import { WebError } from '@deepseek-ai/dsh-web'

/** Stable id this provider registers under. */
export const FIRECRAWL_PROVIDER_ID = 'firecrawl'

/** Default Firecrawl v2 endpoint base; `/search` is the operation. */
export const FIRECRAWL_DEFAULT_BASE_URL = 'https://api.firecrawl.dev/v2'

/** Default result count when neither the request nor the plugin config names one. */
export const FIRECRAWL_DEFAULT_MAX_RESULTS = 5

/** Attribution header sent on every request. Bump with the package version. */
const USER_AGENT = 'dsh-web-search-firecrawl/0.1.0'

/**
 * Map one Firecrawl v2 web result to a normalized source, or `undefined` when
 * it carries no URL or no non-blank snippet (the seam has no other field to
 * derive a snippet from, and inventing one would lie).
 *
 * @param {unknown} result - one entry of the v2 response's `data.web[]`.
 * @returns {import('@deepseek-ai/dsh-web').WebSearchSource | undefined} the
 *   normalized source, or `undefined` when the entry is not portable.
 */
export function mapFirecrawlResult(result) {
  if (typeof result?.url !== 'string' || result.url.length === 0) return undefined
  const snippet = typeof result.description === 'string' ? result.description.trim() : ''
  if (snippet.length === 0) return undefined
  return {
    url: result.url,
    ...(typeof result.title === 'string' && result.title.length > 0 ? { title: result.title } : {}),
    snippet,
  }
}

/**
 * Map a Firecrawl v2 search envelope to a normalized search result.
 *
 * @param {unknown} response - the parsed `POST /search` response body.
 * @returns {import('@deepseek-ai/dsh-web').WebSearchResult} the normalized
 *   result; snippet-less entries are dropped.
 */
export function mapFirecrawlResponse(response) {
  const entries = Array.isArray(response?.data?.web) ? response.data.web : []
  const sources = entries.map(mapFirecrawlResult).filter((source) => source !== undefined)
  return { sources, truncated: false }
}

/** True for a fetch/`AbortSignal` abort, surfaced as `WEB_ABORTED`. */
function isAbortError(error) {
  return error instanceof DOMException && error.name === 'AbortError'
}

/** True for a request limit that can be sent to Firecrawl (a positive whole number). */
function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0
}

/**
 * The Firecrawl-backed search provider. The API key resolves once per search:
 * a literal key wins, otherwise the `resolveApiKey` thunk (the plugin's
 * credential-seam resolution) supplies it. HTTP redirects fail as
 * `WEB_PROVIDER_ERROR`.
 */
export class FirecrawlSearchProvider {
  constructor(options) {
    this.options = options
  }

  /** Stable provider id, registered under `ctx.web`. */
  id = FIRECRAWL_PROVIDER_ID

  available() {
    return ((this.options.apiKey?.length ?? 0) > 0 || this.options.resolveApiKey !== undefined)
      && URL.canParse(this.options.baseURL)
      && isPositiveInteger(this.options.maxResults)
  }

  async search(request, signal) {
    const apiKey = this.options.apiKey ?? await this.options.resolveApiKey?.()
    if (typeof apiKey !== 'string' || apiKey.length === 0) {
      throw new WebError(
        `Firecrawl search unavailable: no API key resolved for ${String(this.options.apiKeyEnv ?? 'FIRECRAWL_API_KEY')}`,
        'WEB_MISSING_CREDENTIAL',
      )
    }
    const maxResults = request.maxResults ?? this.options.maxResults
    let response
    try {
      response = await fetch(`${this.options.baseURL}/search`, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'authorization': `Bearer ${apiKey}`,
          'content-type': 'application/json',
          'accept': 'application/json',
          'user-agent': USER_AGENT,
        },
        body: JSON.stringify({
          query: request.query,
          limit: maxResults,
        }),
        ...(signal !== undefined ? { signal } : {}),
      })
    } catch (error) {
      if (isAbortError(error)) throw new WebError('Firecrawl search aborted', 'WEB_ABORTED', { cause: error })
      throw new WebError(`Firecrawl search request failed: ${String(error)}`, 'WEB_PROVIDER_ERROR', { cause: error })
    }

    if (!response.ok) {
      const status = response.status
      let message = `Firecrawl API error (HTTP ${status})`
      try {
        const parsed = await response.json()
        const detail = parsed?.error ?? parsed?.message
        if (typeof detail === 'string' && detail.length > 0) message = detail
      } catch (error) {
        if (isAbortError(error)) throw new WebError('Firecrawl search aborted', 'WEB_ABORTED', { cause: error })
      }
      throw new WebError(message, 'WEB_PROVIDER_ERROR')
    }

    try {
      return mapFirecrawlResponse(await response.json())
    } catch (error) {
      if (isAbortError(error)) throw new WebError('Firecrawl search aborted', 'WEB_ABORTED', { cause: error })
      throw new WebError(`Firecrawl returned an unprocessable response body: ${String(error)}`, 'WEB_PROVIDER_ERROR', { cause: error })
    }
  }
}
