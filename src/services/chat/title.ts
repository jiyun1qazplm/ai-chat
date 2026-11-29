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

/** 明显的无效输出：模型拒绝或解释时返回这些，应当丢弃并回退 */
const INVALID_PATTERNS = [
  /无法(生成|提供|确定|给出)/,
  /^抱歉/,
  /^对不起/,
  /^(I('| a)m sorry|I cannot)/i,
  /^(作为|我是一个?).{0,12}(模型|助手|AI)/,
  /^根据.{0,10}(请求|要求)/,
]

/**
 * 清洗模型输出：去掉引号、句号、多余空白与「标题：」前缀。
 * 返回空串表示这次内容不可用，调用方应回退到本地截取。
 */
export const cleanTitle = (raw: string): string => {
  let value = raw.trim().split('\n')[0]?.trim() ?? ''
  value = value.replace(/^(标题|对话标题|Title)[:：]\s*/i, '')
  value = value.replace(/^["'「『《]+|["'」』》。，,.!！?？]+$/g, '')
  value = value.trim()
  if (!value) {
    return ''
  }
  // 模型没按要求输出时宁可不用，也不要把一句话当标题
  if (INVALID_PATTERNS.some((pattern) => pattern.test(value))) {
    return ''
  }
  /*
   * 过长通常意味着它在解释而不是给标题。
   * 中文按字数、英文按单词数分别判断，避免误杀正常英文标题。
   */
  const isMostlyAscii = /^[\x20-\x7E]+$/.test(value)
  if (isMostlyAscii ? value.split(/\s+/).length > 8 : [...value].length > 30) {
    return ''
  }
  // 截断：英文保留完整单词，中文按字数
  if (isMostlyAscii) {
    return value.split(/\s+/).slice(0, 6).join(' ')
  }
  return [...value].slice(0, 20).join('')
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
  signal: AbortSignal,
  /** 本次对话实际使用的模型；缺省用设置里的默认模型 */
  modelOverride?: string
): Promise<string> => {
  const settings = useSettings.getState()
  const model = modelOverride?.trim()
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
            model: model || settings.openaiModel,
            system: TITLE_SYSTEM,
            messages,
            images: new Map(),
            reasoningParam: buildReasoningParam(
              model || settings.openaiModel,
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
            model: model || settings.geminiModel,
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
            model: model || settings.claudeModel,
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
              model: (model || 'deepseek-flash') as 'deepseek-flash' | 'deepseek-v4-pro',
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
    // 失败时由调用方回退到本地截取，不打扰用户
    return ''
  }
}
