/**
 * DeepSeek 官方搜索 API 客户端。
 *
 * 与 Tavily 不同，这里用的是 DeepSeek 自研搜索引擎，端点为
 * POST https://api.deepseek.com/v1/tools/search，与聊天接口共用同一个 API Key。
 * 任何服务商（DeepSeek / OpenAI / Gemini / Claude）都能调用它做联网搜索。
 *
 * 文档：https://api-docs.deepseek.com/zh-cn/guides/search/
 */

import { ApiError, request } from './client.js'
import type { WebSearchResult } from './types.js'

export const DEEPSEEK_SEARCH_URL = 'https://api.deepseek.com/v1/tools/search'

type DeepSeekSearchResponse = {
  results?: {
    title?: string
    url?: string
    content?: string
    snippet?: string
    site_name?: string
    published_at?: string
    rerank_score?: number
    authority?: string
  }[]
}

/** 从 URL 取站点名作为来源卡片文字 */
const siteNameOf = (url: string): string | null => {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || null
  } catch {
    return null
  }
}

export type DeepSeekSearchOptions = {
  /** 返回条数，1-50 */
  count?: number
  /** 是否让服务端抓取网页正文，更耗 token */
  needContent?: boolean
  /** 用户原始问题，帮助理解搜索意图 */
  oriQuestion?: string
}

/**
 * 调用 DeepSeek 搜索并转换成应用内的结果结构。
 * 失败时抛出 ApiError，由调用方决定降级方式。
 */
export const searchWithDeepSeek = async (
  apiKey: string,
  query: string,
  signal: AbortSignal,
  options: DeepSeekSearchOptions = {}
): Promise<WebSearchResult[]> => {
  const count = Math.min(50, Math.max(1, options.count ?? 10))
  const response = await request(DEEPSEEK_SEARCH_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query: query.slice(0, 128),
      count,
      need_content: options.needContent ?? false,
      ...(options.oriQuestion ? { ori_question: options.oriQuestion.slice(0, 128) } : {}),
    }),
    signal,
  })
  let payload: DeepSeekSearchResponse
  try {
    payload = (await response.json()) as DeepSeekSearchResponse
  } catch {
    throw new ApiError('protocol', '')
  }
  return (payload.results ?? [])
    .filter((item) => item.url)
    .map(
      (item): WebSearchResult => ({
        type: 'web_search_result',
        title: item.title?.trim() || item.url || '',
        url: item.url ?? '',
        snippet: (item.content || item.snippet || '').trim(),
        site_icon: null,
        site_name: item.site_name ?? siteNameOf(item.url ?? ''),
        encrypted_content: '',
        page_age: item.published_at ?? null,
      })
    )
}

/** 校验 Key 是否可用（发一次最小查询） */
export const verifyDeepSeekSearch = async (apiKey: string): Promise<void> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20000)
  try {
    await searchWithDeepSeek(apiKey, 'test', controller.signal, { count: 1 })
  } finally {
    clearTimeout(timer)
  }
}
