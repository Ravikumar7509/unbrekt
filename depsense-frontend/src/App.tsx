import { Routes, Route, Navigate } from 'react-router-dom';
import LandingPage from './landing/LandingPage';
import PrivacyPolicyPage from './landing/pages/PrivacyPolicyPage';
import TermsOfServicePage from './landing/pages/TermsOfServicePage';
import LoginPage from './auth/LoginPage';
import SignupPage from './auth/SignupPage';
import ForgotPasswordPage from './auth/ForgotPasswordPage';
import ResetPasswordPage from './auth/ResetPasswordPage';
import ProtectedRoute from './auth/ProtectedRoute';
import GuestRoute from './auth/GuestRoute';
import AdminRoute from './auth/AdminRoute';
import AdminPage from './admin/AdminPage';
import DashboardLayout from './dashboard/DashboardLayout';
import OverviewPage from './dashboard/OverviewPage';
import ProjectsPage from './dashboard/ProjectsPage';
import ProjectDetailPage from './dashboard/ProjectDetailPage';
import ChangesPage from './dashboard/ChangesPage';
import ChangeDetailPage from './dashboard/ChangeDetailPage';
import AlertsPage from './dashboard/AlertsPage';
import SettingsPage from './dashboard/SettingsPage';
import WelcomePage from './dashboard/WelcomePage';

/** Top level application routing defining public, guest, and protected pages. */
export default function App() {
  return (
    <Routes>
      {/* Public Pages */}
      <Route path="/" element={<LandingPage />} />
      <Route path="/privacy" element={<PrivacyPolicyPage />} />
      <Route path="/terms" element={<TermsOfServicePage />} />

      {/* Guest Only Routes (Login, Signup, Forgot/Reset Password) */}
      <Route element={<GuestRoute />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
      </Route>

      {/* Authenticated Protected Dashboard Routes */}
      <Route element={<ProtectedRoute />}>
        <Route path="/welcome" element={<WelcomePage />} />
        <Route path="/app" element={<DashboardLayout />}>
          <Route index element={<OverviewPage />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="projects/:id" element={<ProjectDetailPage />} />
          <Route path="changes" element={<ChangesPage />} />
          <Route path="changes/:id" element={<ChangeDetailPage />} />
          <Route path="alerts" element={<AlertsPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
      </Route>

      {/* Super-Admin Protected Route */}
      <Route element={<AdminRoute />}>
        <Route path="/admin" element={<AdminPage />} />
      </Route>

      {/* Catch-all redirect to home */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
