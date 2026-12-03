import { describe, expect, it } from 'vitest'
import zh from '@/i18n/locales/zh'
import ja from '@/i18n/locales/ja'
import en from '@/i18n/locales/en'
import type { TranslationAssessment } from '@/types/api'
import { translationAssessmentDetailKeys } from './translationAssessment'

describe('translation assessment feedback', () => {
  it.each([
    ['activity', '译文中的爱好活动和原文不同。请核对动作和对象。'],
    ['time', '译文中的起床时间和原文不同。请核对几点几分。'],
  ] as const)('shows specific feedback for %s in each locale', (issue, chinese) => {
    expect(translationAssessmentDetailKeys({ result: 'meaning_changed', issue })).toEqual([
      `translation.assessment.issue.${issue}`,
      'translation.assessment.meaning_changed.detail',
    ])
    expect(zh.translation.assessment.issue[issue]).toBe(chinese)
    expect(ja.translation.assessment.issue[issue]).toBeTruthy()
    expect(en.translation.assessment.issue[issue]).toBeTruthy()
  })

  it.each([
    [undefined, 'unrecognized'],
    [{ result: 'equivalent' }, 'equivalent'],
    [{ result: 'meaning_changed' }, 'meaning_changed'],
  ] satisfies [TranslationAssessment | undefined, string][])('retains generic feedback for %j', (assessment, result) => {
    expect(translationAssessmentDetailKeys(assessment)).toEqual([`translation.assessment.${result}.detail`])
  })
})
