// A quiz entry describes what the learner is doing without showing the missing form.
export function grammarIntent(point: { name: string; meaning: string; id: number }) {
  if (point.name === '〜は〜です') return '介绍自己'
  if (point.name === '〜が好きです／嫌いです') return '表达喜好'
  const purpose = point.meaning
    .replace(/[（(].*?[）)]/g, '')
    .replace(/[…。]/g, '')
    .trim()
  return purpose && !/[ぁ-んァ-ヶ]/.test(purpose) ? purpose : '语法练习 ' + point.id
}

// A full explanation exposes every question on this grammar point. A hint
// within a single question is handled separately by the question itself.
export async function recordGrammarExposure(
  point: Pick<import('@/types/api').GrammarPoint,'id'|'quiz_questions'>,
  store: ReturnType<typeof import('../study/Practice').useLibrary>
) {
  if (!store) return true
  for (const question of point.quiz_questions ?? []) {
    const ID = 'grammar:'+point.id+':'+question.id
    const item = store.state?.Practice?.[ID]
    if (item?.First.First || item?.Aid) continue
    const saved=await store.send({
      Op:'practice', Mode:'aid', ID, Text:'查看本语法例句', Page:'/grammar/'+point.id+'?quiz=1'
    })
    if(!saved)return false
  }
  return true
}
