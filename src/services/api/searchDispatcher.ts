/**
 * 统一的联网搜索入口。
 *
 * 按设置里的「搜索来源」分发到 Tavily 或 DeepSeek 搜索，
 * 因此任何服务商（DeepSeek 官方 / OpenAI / Gemini / Claude）都能用同一套搜索能力。
 */

import { formatSearchResults, searchWithTavily } from './tavily.js'
import { searchWithDeepSeek } from './deepseekSearch.js'
import { useSettings } from '../settings.js'
import type { WebSearchResult } from './types.js'

/** 工具调用所需的搜索结果 */
export type SearchOutcome = { results: WebSearchResult[]; text: string }

/**
 * 当前是否配置了可用的外部搜索。
 * 返回 null 表示没有可用的外部搜索，调用方回退到服务商自带搜索。
 */
export const resolveSearch = (): {
  run: (query: string, signal: AbortSignal) => Promise<SearchOutcome>
} | null => {
  const settings = useSettings.getState()
  const provider = settings.searchProvider

  if (provider === 'tavily') {
    const key = settings.tavilyApiKey?.trim()
    if (!key) {
      return null
    }
    return {
      run: async (query, signal) => {
        const { results, answer } = await searchWithTavily(key, query, signal, {
          maxResults: settings.tavilyMaxResults,
          searchDepth: settings.tavilySearchDepth,
          includeAnswer: settings.tavilyIncludeAnswer,
        })
        return { results, text: formatSearchResults(query, results, answer) }
      },
    }
  }

  if (provider === 'deepseek') {
    // 没单独填 Key 时复用 DeepSeek 官方的 Key
    const key = settings.deepseekSearchKey?.trim() || settings.apiKey?.trim()
    if (!key) {
      return null
    }
    return {
      run: async (query, signal) => {
        const results = await searchWithDeepSeek(key, query, signal, {
          count: settings.deepseekSearchCount,
          needContent: settings.deepseekSearchContent,
        })
        return { results, text: formatSearchResults(query, results) }
      },
    }
  }

  return null
}

/** 当前搜索来源是否已配置好，界面用它给出提示 */
export const isSearchConfigured = (): boolean => resolveSearch() !== null
