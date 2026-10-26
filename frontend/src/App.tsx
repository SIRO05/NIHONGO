import { lazy, Suspense, useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from '@/components/Layout';
import { RequireRole } from '@/components/RequireRole';
import { StudyTimerProvider } from '@/hooks/studyTimer';
import { AdminPage } from '@/pages/AdminPage';
import { LoginPage, RegisterPage } from '@/pages/AuthPages';
import { HomePage, LevelsPage } from '@/pages/HomePage';
import { LevelPage } from '@/pages/LevelPage';
import { GuidePage, SoonPage, SourcesPage } from '@/pages/MiscPages';
import { ProfilePage } from '@/pages/ProfilePage';
import { MyKanjiPage } from '@/pages/MyKanjiPage';
import { RecordingsPage } from '@/pages/RecordingsPage';
import { ResourceFixesPage } from '@/pages/ResourceFixesPage';
import { SearchPage } from '@/pages/SearchPage';
import { SectionPage } from '@/pages/SectionPage';
import { StatsPage } from '@/pages/StatsPage';
import { TeacherPage } from '@/pages/TeacherPage';
import { AllBooksPage, BookPage, LibraryPage, TestsPage } from '@/modules/textbooks/LibraryPages';
import { MethodPage, ReviewPage } from '@/modules/textbooks/ReviewPage';
import { UnitPage } from '@/modules/textbooks/UnitPage';
import { WordBookPage, WordBookUnitPage } from '@/modules/textbooks/WordBookPages';
import { useAuth } from '@/store/auth';
import { Loading } from '@/components/Loading';

// the importer brings pdf.js (~1 MB) — loaded only when someone opens it
const ImportPage = lazy(() => import('@/modules/importer/ImportPage').then((m) => ({ default: m.ImportPage })));
const EditImportPage = lazy(() => import('@/modules/importer/ImportPage').then((m) => ({ default: m.EditImportPage })));

export default function App() {
  const refresh = useAuth((s) => s.refresh);
  useEffect(() => { void refresh(); }, [refresh]);

  // HashRouter keeps deep links working on static hosting (GitHub Pages) without server rewrites.
  return (
    <HashRouter>
      <StudyTimerProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<HomePage />} />
            <Route path="levels" element={<LevelsPage />} />
            <Route path="level/:id" element={<LevelPage />} />
            <Route path="section/:key" element={<SectionPage />} />
            <Route path="wordbook/:bookId" element={<WordBookPage />} />
            <Route path="wordbook/:bookId/:unitId" element={<WordBookUnitPage />} />
            <Route path="search" element={<SearchPage />} />
            <Route path="stats" element={<StatsPage />} />
            <Route path="login" element={<LoginPage />} />
            <Route path="register" element={<RegisterPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="recordings" element={<RecordingsPage />} />
            <Route path="my-kanji" element={<MyKanjiPage />} />
            <Route path="fixes" element={<ResourceFixesPage />} />
            <Route path="teacher" element={<RequireRole roles={['teacher', 'admin']}><TeacherPage /></RequireRole>} />
            <Route path="admin" element={<RequireRole roles={['admin']}><AdminPage /></RequireRole>} />
            <Route path="study/:skill" element={<LibraryPage />} />
            <Route path="library" element={<AllBooksPage />} />
            <Route path="tests" element={<TestsPage />} />
            <Route path="book/:bookId" element={<BookPage />} />
            <Route path="book/:bookId/:unitId" element={<UnitPage />} />
            <Route path="import" element={<Suspense fallback={<Loading />}><ImportPage /></Suspense>} />
            <Route path="import/edit/:bookId" element={<Suspense fallback={<Loading />}><EditImportPage /></Suspense>} />
            <Route path="review" element={<ReviewPage />} />
            <Route path="method" element={<MethodPage />} />
            <Route path="sources" element={<SourcesPage />} />
            <Route path="guide" element={<GuidePage />} />
            <Route path="soon/:id" element={<SoonPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </StudyTimerProvider>
    </HashRouter>
  );
}
