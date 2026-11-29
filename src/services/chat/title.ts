/**
 * 会话标题生成：用当前服务商发一次极短请求，让模型根据第一轮对话起标题。
 *
 * 只在会话还没有标题时调用一次；失败时回退到本地截取，不影响对话本身。
 */

import { DEFAULT_CLAUDE_BASE_URL, streamClaudeMessage } from '../api/claude.js'
import { DEFAULT_GEMINI_BASE_URL, streamGeminiMessage } from '../api/gemini.js'
import { streamOpenAIMessage } from '../api/openai.js'
import { streamOfficialWithTools } from '../api/officialTools.js'
import { buildReasoningParam } from '../api/reasoning.js'
import type { MessageStreamEvent } from '../api/types.js'
import { useSettings } from '../settings.js'

/** 标题生成指令：要求极短、无标点、不要引号 */
const TITLE_SYSTEM = `你是一个对话标题生成器。根据用户的第一句提问和助手的第一句回答，生成一个简短的对话标题。

要求：
- 3 到 12 个字（或等长的英文单词）
- 概括对话主题，不要复述原句
- 不加引号、不加句号、不使用「关于」「讨论」这类空词
- 只输出标题本身，不要输出任何其他内容`

/** 收集流式文本，只取正文增量 */
const collectText = async (stream: AsyncGenerator<MessageStreamEvent>): Promise<string> => {
  let text = ''
  for await (const event of stream) {
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      text += event.delta.text
    }
  }
  return text
}

/** 清洗模型输出：去掉引号、句号、多余空白与「标题：」前缀 */
export const cleanTitle = (raw: string): string => {
  let value = raw.trim().split('\n')[0]?.trim() ?? ''
  value = value.replace(/^(标题|对话标题|Title)[:：]\s*/i, '')
  value = value.replace(/^["'「『《]+|["'」』》。，,.!！?？]+$/g, '')
  return [...value.trim()].slice(0, 20).join('')
}

/** 本地兜底：提问的第一行，最多 24 字 */
export const localTitle = (content: string): string => {
  const line = content.trim().split('\n')[0]?.trim() ?? ''
  return [...line].slice(0, 24).join('')
}

/**
 * 让当前服务商生成一个标题。
 * 返回空串表示生成失败，调用方回退到本地截取。
 */
export const generateTitle = async (
  question: string,
  answer: string,
  signal: AbortSignal
): Promise<string> => {
  const settings = useSettings.getState()
  const input = `用户：${question.slice(0, 500)}\n\n助手：${answer.slice(0, 800)}`
  const messages = [{ role: 'user' as const, content: input }]

  try {
    let raw = ''
    switch (settings.provider) {
      case 'openai':
        raw = await collectText(
          streamOpenAIMessage({
            baseUrl: settings.openaiBaseUrl,
            apiKey: settings.openaiApiKey ?? '',
            model: settings.openaiModel,
            system: TITLE_SYSTEM,
            messages,
            images: new Map(),
            reasoningParam: buildReasoningParam(
              settings.openaiModel,
              false,
              settings.reasoningMode,
              settings.reasoningOnMode
            ),
            signal,
          })
        )
        break
      case 'gemini':
        raw = await collectText(
          streamGeminiMessage({
            baseUrl: settings.geminiBaseUrl || DEFAULT_GEMINI_BASE_URL,
            apiKey: settings.geminiApiKey ?? '',
            model: settings.geminiModel,
            system: TITLE_SYSTEM,
            messages,
            images: new Map(),
            // 标题不需要思考
            thinking: { thinkingBudget: 0 },
            signal,
          })
        )
        break
      case 'claude':
        raw = await collectText(
          streamClaudeMessage({
            baseUrl: settings.claudeBaseUrl || DEFAULT_CLAUDE_BASE_URL,
            apiKey: settings.claudeApiKey ?? '',
            model: settings.claudeModel,
            system: TITLE_SYSTEM,
            messages,
            images: new Map(),
            maxTokens: 64,
            signal,
          })
        )
        break
      default:
        raw = await collectText(
          streamOfficialWithTools(
            settings.apiKey ?? '',
            {
              model: 'deepseek-flash',
              system: TITLE_SYSTEM,
              messages,
              thinking: { type: 'disabled' },
              safety_check: { level: 'high' },
              tools: [],
            },
            // 标题请求不需要任何本地工具
            () => Promise.resolve(''),
            signal
          )
        )
    }
    return cleanTitle(raw)
  } catch {
    return ''
  }
}
