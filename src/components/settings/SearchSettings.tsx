import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { verifyDeepSeekSearch } from '../../services/api/deepseekSearch.js'
import { setSearchSettings, useSettings } from '../../services/settings.js'
import { ApiError } from '../../services/api/client.js'
import { classifyApiError } from '../../services/api/errors.js'
import { Button } from '../base/Button.js'
import { Select } from '../base/Select.js'
import { showToast } from '../base/toastState.js'
import { TavilyField, TavilyOptions } from './ProviderSettings.js'
import styles from './Settings.module.css'

/**
 * 联网搜索设置：独立于 AI 服务商，任何模式下都能用。
 * 支持 Tavily 与 DeepSeek 官方搜索两种来源。
 */
export const SearchSettings = () => {
  const t = useTranslate()
  const provider = useSettings((state) => state.searchProvider)
  const deepseekKey = useSettings((state) => state.deepseekSearchKey) ?? ''
  const deepseekCount = useSettings((state) => state.deepseekSearchCount)
  const deepseekContent = useSettings((state) => state.deepseekSearchContent)
  const apiKey = useSettings((state) => state.apiKey) ?? ''

  const [keyDraft, setKeyDraft] = useState(deepseekKey)
  const [testing, setTesting] = useState(false)

  return (
    <>
      <div className={styles.cell}>
        <div className={styles.apiKey}>
          <div className={styles.label}>{t('searchProviderTitle')}</div>
          <Select
            ariaLabel={t('searchProviderTitle')}
            value={provider}
            options={[
              { value: 'tavily' as const, label: t('searchProviderTavily') },
              { value: 'deepseek' as const, label: t('searchProviderDeepseek') },
              { value: 'none' as const, label: t('searchProviderNone') },
            ]}
            onChange={(value) => setSearchSettings({ provider: value })}
          />
          <div className={styles.description}>{t('searchProviderDescription')}</div>
        </div>
      </div>

      {provider === 'tavily' ? (
        <>
          <TavilyField />
          <TavilyOptions />
        </>
      ) : null}

      {provider === 'deepseek' ? (
        <div className={styles.cell}>
          <div className={styles.apiKey}>
            <div className={styles.label}>{t('deepseekSearchKey')}</div>
            <div className={styles.apiKeyInput}>
              <input
                type="text"
                className={styles.masked}
                autoComplete="off"
                spellCheck={false}
                placeholder={apiKey ? t('deepseekSearchKeyHint') : t('openaiApiKeyPlaceholder')}
                value={keyDraft}
                onChange={(event) => setKeyDraft(event.target.value)}
              />
            </div>
            <div className={styles.description}>{t('deepseekSearchKeyDescription')}</div>

            <div className={styles.reasoningRow}>
              <span className={styles.reasoningLabel}>{t('deepseekSearchCount')}</span>
              <div className={styles.stepper}>
                <Button
                  size="s"
                  variant="outlined"
                  disabled={deepseekCount <= 1}
                  onClick={() => setSearchSettings({ deepseekCount: deepseekCount - 1 })}
                >
                  −
                </Button>
                <span className={styles.stepperValue}>{deepseekCount}</span>
                <Button
                  size="s"
                  variant="outlined"
                  disabled={deepseekCount >= 50}
                  onClick={() => setSearchSettings({ deepseekCount: deepseekCount + 1 })}
                >
                  +
                </Button>
              </div>
            </div>

            <div className={styles.reasoningRow}>
              <span className={styles.reasoningLabel}>{t('deepseekSearchContent')}</span>
              <Select
                ariaLabel={t('deepseekSearchContent')}
                value={deepseekContent ? 'on' : 'off'}
                options={[
                  { value: 'off' as const, label: t('memoryOff') },
                  { value: 'on' as const, label: t('memoryOn') },
                ]}
                onChange={(value) => setSearchSettings({ deepseekContent: value === 'on' })}
              />
            </div>
            <div className={styles.description}>{t('deepseekSearchContentHint')}</div>

            <Button
              block
              disabled={testing}
              onClick={async () => {
                const key = keyDraft.trim() || apiKey.trim()
                if (!key) {
                  showToast({ key: 'deepseekSearchNoKey', type: 'error' })
                  return
                }
                setTesting(true)
                try {
                  setSearchSettings({ deepseekKey: keyDraft.trim() || null })
                  await verifyDeepSeekSearch(key)
                  showToast({ key: 'searchTestOk' })
                } catch (cause) {
                  const kind = classifyApiError(cause)
                  showToast({
                    key:
                      kind === 'unauthorized'
                        ? 'deepseekSearchInvalid'
                        : 'openaiVerificationFailed',
                    params:
                      kind === 'unauthorized'
                        ? undefined
                        : {
                            message: cause instanceof ApiError ? cause.message : String(cause),
                          },
                    type: 'error',
                  })
                } finally {
                  setTesting(false)
                }
              }}
            >
              {t(testing ? 'searchTesting' : 'searchTest')}
            </Button>
          </div>
        </div>
      ) : null}
    </>
  )
}
