import { Routes, Route } from 'react-router-dom';
import LandingPage from './landing/LandingPage';
import HomeRoute from './auth/HomeRoute';
import AboutPage from './landing/pages/AboutPage';
import ContactPage from './landing/pages/ContactPage';
import PricingPage from './landing/pages/PricingPage';
import PrivacyPolicyPage from './landing/pages/PrivacyPolicyPage';
import TermsOfServicePage from './landing/pages/TermsOfServicePage';
import RefundPolicyPage from './landing/pages/RefundPolicyPage';
import CookiePolicyPage from './landing/pages/CookiePolicyPage';
import DocumentationPage from './landing/pages/DocumentationPage';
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
import BillingPage from './dashboard/BillingPage';
import SupportPage from './dashboard/SupportPage';
import WelcomePage from './dashboard/WelcomePage';
import ImpactPage from './dashboard/ImpactPage';
import { CookieConsentBanner } from './shared/ui/CookieConsentBanner';
import { PublicConfigProvider } from './shared/hooks/PublicConfigProvider';
import { RouteSeo } from './shared/seo/RouteSeo';
import {
  GlobalErrorBoundary,
  NotFoundPage,
  ForbiddenPage,
  ServerErrorPage,
  MaintenancePage,
  RateLimitPage
} from './shared/ui/ErrorPages';

/** Top level application routing defining public, legal, error, guest, and protected pages. */
export default function App() {
  return (
    <GlobalErrorBoundary>
      <PublicConfigProvider>
        <RouteSeo />
        <Routes>
        {/* Public & Legal Compliance Pages */}
        <Route path="/" element={<HomeRoute />} />
        <Route path="/landing" element={<LandingPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/products" element={<PricingPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/privacy" element={<PrivacyPolicyPage />} />
        <Route path="/terms" element={<TermsOfServicePage />} />
        <Route path="/terms-and-conditions" element={<TermsOfServicePage />} />
        <Route path="/refund-policy" element={<RefundPolicyPage />} />
        <Route path="/cookie-policy" element={<CookiePolicyPage />} />
        <Route path="/docs" element={<DocumentationPage />} />

        {/* Dedicated HTTP Error & Maintenance Pages */}
        <Route path="/403" element={<ForbiddenPage />} />
        <Route path="/404" element={<NotFoundPage />} />
        <Route path="/429" element={<RateLimitPage />} />
        <Route path="/500" element={<ServerErrorPage />} />
        <Route path="/maintenance" element={<MaintenancePage />} />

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
            <Route path="impact" element={<ImpactPage />} />
            <Route path="impact/:id" element={<ImpactPage />} />
            <Route path="alerts" element={<AlertsPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="billing" element={<BillingPage />} />
            <Route path="support" element={<SupportPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
          <Route path="/app/*" element={<NotFoundPage />} />
        </Route>

        {/* Super-Admin Protected Route */}
        <Route element={<AdminRoute />}>
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/admin/*" element={<NotFoundPage />} />
        </Route>

        {/* 404 Catch-All Route */}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>

      {/* Global Cookie & Storage Consent Governance Banner */}
      <CookieConsentBanner />
      </PublicConfigProvider>
    </GlobalErrorBoundary>
  );
}
