// API response wrapper from backend
export interface APIResponse<T> {
  data: T
}

export interface APIError {
  code: string
  message: string
  details?: Record<string, unknown>
}

// JLPT level
export type JLPTLevel = 'N5' | 'N4' | 'N3' | 'N2' | 'N1'

// User
export interface User {
  id: number
  name: string
  email: string
  jlpt_levels: JLPTLevel[]
  streak_days: number
  created_at: string
}

export interface ModuleStat {
  due_count: number
  mastered_count: number
  total_count: number
  today_completed: number
  daily_goal: number
}

export interface UserStats {
  streak_days: number
  modules: Record<string, ModuleStat>
}

export interface DailyGoals {
  word: number
  grammar: number
  speaking: number
  writing: number
  translation: number
}

// Daily plan — GET /api/v1/daily-plan
export type DailyPlanModuleKey = 'word' | 'grammar' | 'speaking' | 'writing' | 'translation'
export type DailyPlanItemStatus = 'done' | 'in_progress' | 'todo'

export interface DailyPlanItem {
  key: DailyPlanModuleKey
  path: string
  goal: number
  completed: number
  remaining: number
  due_count: number
  status: DailyPlanItemStatus
  percent: number
}

export interface DailyPlan {
  date: string
  timezone: string
  streak_days: number
  total_goal: number
  total_completed: number
  remaining: number
  percent: number
  completed: boolean
  items: DailyPlanItem[]
}

// Word
export interface WordExample {
  id?: number
  japanese: string
  chinese: string
  furigana_html?: string
}

export interface Word {
  id: number
  kanji_form: string
  reading: string
  part_of_speech: string
  meaning: string
  jlpt_level: JLPTLevel
  examples: WordExample[]
  reading_type: string
  verb_type: string
  audio_url?: string
}

export interface WordRecord {
  id: number
  user_id: number
  word_id: number
  mastery_level: number
  next_review_at: string
  ease_factor: number
  interval: number
  updated_at: string
}

export interface WordCard {
  word: Word
  record: WordRecord
  is_new: boolean
}

// Grammar
export type QuizType = 'fill_blank' | 'multi_choice'

export interface QuizQuestion {
  id: number
  type: QuizType
  prompt: string
  options?: string[]
  explanation: string
}

export interface GrammarExample {
  id?: number
  japanese: string
  chinese: string
  furigana_html?: string
}

export interface GrammarPoint {
  id: number
  name: string
  meaning: string
  conjunction_rule: string
  usage_note: string
  jlpt_level: JLPTLevel
  examples: GrammarExample[]
  quiz_questions: QuizQuestion[]
}

export interface GrammarPointWithStatus extends GrammarPoint {
  user_status: 'unlearned' | 'learning' | 'mastered'
  last_quiz_score: number // -1 = never quizzed, 0-100 = last quiz score
}

// Grammar library search (GET /api/v1/grammar/search?q=...)
export interface GrammarSearchHit {
  snippet?: string
  id: number
  name: string
  meaning: string
  jlpt_level: JLPTLevel
}

export interface GrammarSearchResult {
  query: string
  exact_match_id: number // 0 = the library has no full entry for this annotation
  points: GrammarSearchHit[]
}

export interface QuizSubmission {
  question_id: number
  answer: string
}

export interface QuizItemResult {
  question_id: number
  correct: boolean
  user_answer: string
  expected: string
  explanation: string
}

export interface QuizResult {
  score: number
  results: QuizItemResult[]
}

// Lesson
export interface FuriganaToken {
  surface: string
  reading: string
}

export interface Sentence {
  index: number
  tokens: FuriganaToken[]
  chinese: string
  start_ms: number
  end_ms: number
  // Optional paragraph index. Missing means paragraph 0 (legacy lessons).
  paragraph?: number
}

export interface LessonSummary {
  id: number
  title: string
  jlpt_level: JLPTLevel
  tags: string[]
  char_count: number
  audio_url: string
  video_url: string
  shadowing_enabled: boolean
  shadowing_version: number
  shadowing_config: Record<string, unknown>
}

export interface Lesson extends LessonSummary {
  sentences: Sentence[]
  word_ids: number[]
}

// Speaking
export interface SentenceAnnotation {
  sentence_index: number
  score: number
  note: string
}

export interface ScoreResult {
  overall_score: number
  annotations: SentenceAnnotation[]
}

export interface SpeakingMaterial {
  id: number
  type: string
  title: string
  text: string
  audio_url: string
  jlpt_level: string
}

export interface SpeakingRecord {
  id: number
  user_id: number
  type: string
  material_id: number
  score: number
  audio_ref: string
  practiced_at: string
}

// Writing
export interface AIFeedback {
  score: number
  grammar_correct: boolean
  vocab_correct: boolean
  issue_description: string
  corrected_sentence: string
  alternative_phrases: string[]
  reference_answer: string
}

export interface WritingQuestion {
  id: number
  type: 'input' | 'sentence'
  prompt: string
  hint?: string
  jlpt_level?: string
  grammar_point_id?: number
}

export type WritingMode = 'essay' | 'sentence'

export interface WritingDraft {
  topic_id: string
  type: WritingMode
  user_answer: string
  updated_at: string
}

export interface WritingTopic {
  id: string
  title: string
  jlpt_level: JLPTLevel
  essay_prompt: string
  sentence_prompt: string
  practiced: boolean
}

export interface WritingRecord {
  id: number
  type: 'input' | WritingMode
  question: string
  user_answer: string
  ai_feedback?: AIFeedback
  score: number
  knowledge_links?: PracticeKnowledgeLink[]
  practiced_at: string
}

// Note
export type NoteType = 'word' | 'grammar' | 'sentence'

export type LinkRelation = 'related' | 'uses_word' | 'uses_grammar' | 'context'

export interface Note {
  id: number
  type: NoteType
  title: string
  content: string
  source_text: string
  reference_id?: number
  reference_type?: string
  tags: string[]
  created_at: string
  updated_at: string
}

export interface NoteLink {
  id: number
  note_id: number
  target_note_id: number
  relation: LinkRelation
  target_note?: Note
}

export interface NoteDetail extends Note {
  links: NoteLink[]
  backlinks: NoteLink[]
}

export interface PaginatedNotes {
  items: Note[]
  total: number
  page: number
  size: number
}

// Notion note synchronization
export interface NoteSyncTarget {
  id: number
  type: 'notion'
  name: string
  data_source_id: string
  token_env: string
  title_property: string
  tags_property: string
  flow_id_property: string
  sync_tags: string[]
  enabled: boolean
  auto_push: boolean
  has_token: boolean
  created_at: string
  updated_at: string
}

export interface NoteSyncTargetInput {
  name: string
  data_source_id: string
  token_env?: string
  title_property?: string
  tags_property?: string
  flow_id_property?: string
  sync_tags?: string[]
  enabled?: boolean
  auto_push?: boolean
}

export interface NoteSyncBinding {
  note_id: number
  target_id: number
  created_at: string
  updated_at: string
}

export interface NoteSyncState {
  note_id: number
  target_id: number
  external_page_id: string
  external_url: string
  local_hash: string
  external_hash: string
  last_direction?: 'push' | 'pull' | 'delete' | 'restore'
  last_synced_at?: string
  last_error?: string
  pending_delete: boolean
  updated_at: string
}

export interface NoteSyncResult {
  created: number
  updated: number
  imported: number
  skipped: number
  pending_delete: number
  errors?: Array<{ note_id?: number; page_id?: string; message: string }>
}

export interface NoteSyncResult {
  created: number
  updated: number
  imported: number
  skipped: number
  pending_delete: number
  errors?: Array<{ note_id?: number; page_id?: string; message: string }>
}

// Summary
export interface SessionSummary {
  session_id: string
  module: string
  strengths: string[]
  weaknesses: string[]
  suggestions: string
  score_summary: Record<string, number>
  created_at: string
}

// Translation
export type TranslationDirection = 'cn2jp' | 'jp2cn'

export interface GrammarExplanation {
  grammar_point: string
  explanation: string
  evidence?: string
  matched_db_id?: number
}

export interface TranslationFeedback {
  ai_score: number
  grammar_explanations: GrammarExplanation[]
  grammar_source?: 'bank' | 'ai' | 'local'
  issue_description: string
  corrected_translation: string
  reference_translation: string
}

export interface TranslationAssessment {
  result: 'reference_match' | 'equivalent' | 'meaning_changed' | 'unrecognized' | 'no_reference'
  issue?: 'polarity' | 'participant' | 'activity' | 'time'
  grammar_explanations?: GrammarExplanation[]
  grammar_source?: 'bank' | 'local'
}

export interface TranslationSource {
  id: number
  title: string
  source_type: 'manual' | 'url' | 'api'
  source_url: string
  api_endpoint: string
  raw_content: string
  jlpt_levels?: JLPTLevel[]
  direction?: string
  created_at: string
}

export interface TranslationSentence {
  id: number
  source_id: number
  direction: TranslationDirection
  source_text: string
  reference_translation: string
  position: number
  jlpt_level?: JLPTLevel
}

export interface PracticeKnowledgeLink {
  kind: 'word' | 'grammar'
  id: number
  title: string
  reading?: string
  meaning: string
  jlpt_level: JLPTLevel
}

export interface TranslationRecord {
  id: number
  user_id: number
  sentence_id: number
  user_translation: string
  reference_translation?: string
  reference_tokens?: FuriganaToken[]
  score?: number
  rule_score?: number
  ai_feedback?: TranslationFeedback
  assessment?: TranslationAssessment
  knowledge_links?: PracticeKnowledgeLink[]
  practiced_at: string
}

// Mistake book (错题本)
export type MistakeModule = 'study' | 'word' | 'grammar' | 'writing' | 'translation'
export type MistakeStatus = 'unmastered' | 'mastered'

export interface Mistake {
  id: number
  user_id: number
  module: MistakeModule
  item_key: string
  prompt: string
  user_answer: string
  correct_answer: string
  explanation: string
  source_path: string
  status: MistakeStatus
  wrong_count: number
  created_at: string
  updated_at: string
}

export interface MistakeList {
  items: Mistake[]
  total: number
  page: number
  size: number
}

export interface CreateMistakeInput {
  module: MistakeModule
  item_key: string
  prompt: string
  user_answer: string
  correct_answer: string
  explanation: string
  source_path: string
}
