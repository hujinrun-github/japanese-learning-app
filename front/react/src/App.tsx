import { lazy } from 'react'
import {useInterfaceText} from '@/i18n/interfaceText'
import {WordPractice} from './pages/study/WordPractice'
import {ShadowLibrary} from './pages/study/LibraryPage'
import { StudyPage } from './pages/study/StudyPage'
import { enabled } from './pages/study/entry'
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider } from '@/contexts/AuthContext'
import { ProtectedLayout } from '@/router/ProtectedLayout'
import { LoginPage } from '@/pages/auth/LoginPage'
import { RegisterPage } from '@/pages/auth/RegisterPage'
import { ForgotPasswordPage } from '@/pages/auth/ForgotPasswordPage'
import { ResetPasswordPage } from '@/pages/auth/ResetPasswordPage'

const HomePage = lazy(() => import('@/pages/home/HomePage').then(m => ({ default: m.HomePage })))
const WordReviewPage = lazy(() => import('@/pages/word/WordReviewPage').then(m => ({ default: m.WordReviewPage })))
const GrammarListPage = lazy(() => import('@/pages/grammar/GrammarListPage').then(m => ({ default: m.GrammarListPage })))
const GrammarDetailPage = lazy(() => import('@/pages/grammar/GrammarDetailPage').then(m => ({ default: m.GrammarDetailPage })))
const SpeakingPage = lazy(() => import('@/pages/speaking/SpeakingPage').then(m => ({ default: m.SpeakingPage })))
const TranslationListPage = lazy(() => import('@/pages/translation/TranslationListPage').then(m => ({ default: m.TranslationListPage })))
const TranslationPracticePage = lazy(() => import('@/pages/translation/TranslationPracticePage').then(m => ({ default: m.TranslationPracticePage })))
const WritingTopicListPage = lazy(() => import('@/pages/writing/WritingTopicListPage').then(m => ({ default: m.WritingTopicListPage })))
const WritingQueuePage = lazy(() => import('@/pages/writing/WritingQueuePage').then(m => ({ default: m.WritingQueuePage })))
const WritingQuestionsPage = lazy(() => import('@/pages/writing/WritingQuestionsPage').then(m => ({ default: m.WritingQuestionsPage })))
const LessonListPage = lazy(() => import('@/pages/lesson/LessonListPage').then(m => ({ default: m.LessonListPage })))
const LessonDetailPage = lazy(() => import('@/pages/lesson/LessonDetailPage').then(m => ({ default: m.LessonDetailPage })))
const ShadowingPage = lazy(() => import('@/pages/shadowing/ShadowingPage').then(m => ({ default: m.ShadowingPage })))
const NoteListPage = lazy(() => import('@/pages/note/NoteListPage').then(m => ({ default: m.NoteListPage })))
const NoteEditPage = lazy(() => import('@/pages/note/NoteEditPage').then(m => ({ default: m.NoteEditPage })))
const NoteDetailPage = lazy(() => import('@/pages/note/NoteDetailPage').then(m => ({ default: m.NoteDetailPage })))
const StudyPlanPage = lazy(() => import('@/pages/studyplan/StudyPlanPage').then(m => ({ default: m.StudyPlanPage })))
const SettingsPage = lazy(() => import('@/pages/settings/SettingsPage'))
const ErrataHistoryPage = lazy(() => import('@/pages/errata/ErrataHistoryPage').then(m => ({ default: m.ErrataHistoryPage })))
const FavoritesPage = lazy(() => import('@/pages/favorites/FavoritesPage').then(m => ({ default: m.FavoritesPage })))
const MistakesPage = lazy(() => import('@/pages/mistakes/MistakesPage').then(m => ({ default: m.MistakesPage })))
const ListeningPage = lazy(() => import('@/pages/listening/ListeningPage').then(m => ({ default: m.ListeningPage })))
const ListeningTrainingPage = lazy(() => import('@/pages/listening/ListeningTrainingPage').then(m => ({ default: m.ListeningTrainingPage })))
const SearchPage = lazy(() => import('@/pages/search/SearchPage'))
const WordEntryPage = lazy(() => import('@/pages/search/WordEntryPage'))

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public routes */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />

          {/* Protected routes */}
          <Route element={<ProtectedLayout />}>
            <Route index element={enabled?<StudyPage/>:<HomePage/>} />
            {enabled && <Route path="/study" element={<StudyPage />} />}
            <Route path="/search" element={<SearchPage />} />
            <Route path="/search/words/:id" element={<WordEntryPage />} />
            <Route path="/words/review" element={enabled?<WordPractice/>:<WordReviewPage/>} />
            <Route path="/grammar" element={<GrammarListPage />} />
            <Route path="/grammar/:id" element={<GrammarDetailPage />} />
            <Route path="/shadowing" element={<ShadowLibrary/>} />
            <Route path="/speaking" element={<SpeakingPage />} />
            <Route path="/listening" element={<ListeningPage />} />
            <Route path="/listening/:id" element={<ListeningTrainingPage />} />
            <Route path="/writing" element={<WritingTopicListPage />} />
            <Route path="/writing/practice" element={<WritingQueuePage />} />
            <Route path="/writing/questions" element={<WritingQuestionsPage />} />
            <Route path="/lesson" element={<LessonListPage />} />
            <Route path="/lesson/:id" element={<LessonDetailPage />} />
            <Route path="/lesson/:id/shadowing" element={<ShadowingPage />} />
            <Route path="/notes" element={<NoteListPage />} />
            <Route path="/notes/new" element={<NoteEditPage />} />
            <Route path="/notes/:id" element={<NoteDetailPage />} />
            <Route path="/translation" element={<TranslationListPage />} />
            <Route path="/translation/practice" element={<TranslationPracticePage />}>
              <Route path="grammar" element={<GrammarListPage fromTranslation />} />
              <Route path="grammar/:id" element={<GrammarDetailPage fromTranslation />} />
            </Route>
            <Route path="/study-plan" element={<StudyPlanPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/errata" element={<ErrataHistoryPage />} />
            <Route path="/favorites" element={<FavoritesPage />} />
            <Route path="/mistakes" element={<MistakesPage />} />
            <Route path="*" element={<UnknownPage/>}/>
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}

function UnknownPage(){
  const ui = useInterfaceText()

  const {pathname}=useLocation()
  return <section className="coast-block" role="alert">
    <h1>{ui('未找到此页面')}</h1>
    <p>{pathname}</p>
    <div className="coast-actions"><Link to="/">{ui('返回今日')}</Link><Link to="/study?view=solo">{ui('自选材料')}</Link></div>
  </section>
}
