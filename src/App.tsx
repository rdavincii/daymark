import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/auth/AuthProvider';
import { AuthScreen } from '@/features/auth/AuthScreens';
import { DataProvider, LoadingScreen } from '@/data/DataProvider';
import { SettingsProvider } from '@/data/settings';
import { ConfirmProvider } from '@/ui/Confirm';
import { ToastHost } from '@/ui/ToastHost';
import { ErrorBoundary } from '@/ui/ErrorBoundary';
import { UpdatePrompt } from '@/ui/UpdatePrompt';
import { AppShell } from '@/features/shell/AppShell';
import TodayPage from '@/features/today/TodayPage';
import { HabitsPage } from '@/features/habits/HabitsPage';
import { HabitDetailPage } from '@/features/habits/HabitDetailPage';
import { PlannerPage } from '@/features/planner/PlannerPage';

// Heavier / less-visited screens load on demand so the first screen appears quickly.
const JournalPage = lazy(() => import('@/features/journal/JournalPage'));
const ProgressPage = lazy(() => import('@/features/progress/ProgressPage'));
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage'));
const SearchPage = lazy(() => import('@/features/search/SearchPage'));
const WorkoutPage = lazy(() => import('@/features/workout/WorkoutPage'));
const SkincarePage = lazy(() => import('@/features/skincare/SkincarePage'));

function Gate() {
  const { status, user } = useAuth();
  if (status === 'loading') return <LoadingScreen />;
  if (status === 'signedOut' || !user) return <AuthScreen />;
  return (
    <DataProvider userId={user.id}>
      <SettingsProvider>
        <BrowserRouter>
          <Suspense fallback={<LoadingScreen />}>
            <Routes>
              <Route element={<AppShell />}>
                <Route index element={<TodayPage />} />
                <Route path="habits" element={<HabitsPage />} />
                <Route path="habits/:id" element={<HabitDetailPage />} />
                <Route path="planner" element={<PlannerPage />} />
                <Route path="workout" element={<WorkoutPage />} />
                <Route path="skincare" element={<SkincarePage />} />
                <Route path="journal" element={<JournalPage />} />
                <Route path="progress" element={<ProgressPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="search" element={<SearchPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </Suspense>
        </BrowserRouter>
      </SettingsProvider>
    </DataProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ConfirmProvider>
          <Gate />
          <ToastHost />
          <UpdatePrompt />
        </ConfirmProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
