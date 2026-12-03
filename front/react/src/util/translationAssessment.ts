import type { TranslationAssessment } from '@/types/api'

export function translationAssessmentDetailKeys(assessment?: TranslationAssessment): string[] {
  const detail = `translation.assessment.${assessment?.result ?? 'unrecognized'}.detail`
  if (assessment?.result !== 'meaning_changed' || !assessment.issue) {
    return [detail]
  }
  return [`translation.assessment.issue.${assessment.issue}`, detail]
}
