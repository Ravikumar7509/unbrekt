import { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X, ArrowRight } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { BrandLogo } from '../../shared/ui/BrandLogo';

/** Production-grade sticky navigation bar with direct anchor links and auth awareness. */
export default function NavBar() {
  const { isLoggedIn, user, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  const isOnLanding = location.pathname === '/' || location.pathname === '/landing';

  const handleHowItWorksClick = () => {
    window.dispatchEvent(new CustomEvent('unbrekt:topology-tab', { detail: 'overview' }));
  };

  const renderNavSectionLink = (id: string, label: string, isMobile = false) => {
    const className = isMobile
      ? 'py-1 text-[#0D0D0C] font-medium'
      : 'hover:text-[#0D0D0C] transition-colors';

    if (id === 'pricing' && !isOnLanding) {
      return (
        <Link
          to="/pricing"
          onClick={() => isMobile && setMobileMenuOpen(false)}
          className={`${className} text-[#0D0D0C] font-semibold`}
        >
          {label}
        </Link>
      );
    }

    if (isOnLanding) {
      return (
        <a
          href={`#${id}`}
          onClick={() => {
            if (id === 'how') handleHowItWorksClick();
            if (isMobile) setMobileMenuOpen(false);
          }}
          className={className}
        >
          {label}
        </a>
      );
    }

    return (
      <Link
        to={isLoggedIn ? `/landing#${id}` : `/#${id}`}
        onClick={() => isMobile && setMobileMenuOpen(false)}
        className={className}
      >
        {label}
      </Link>
    );
  };

  return (
    <nav className={`sticky top-0 z-50 ${mobileMenuOpen ? 'bg-[#F3F1EA]' : 'bg-[#F3F1EA]/85 backdrop-blur-md'} border-b border-[#DCD8CB] transition-colors`}>
      <div className="max-w-7xl mx-auto px-6 h-[62px] flex items-center justify-between">
        {/* Brand Logo */}
        <Link to={isOnLanding ? '/' : isLoggedIn ? '/landing' : '/'} className="group">
          <BrandLogo size="md" />
        </Link>

        {/* Center Desktop Navigation - Visible on >= 1024px */}
        <div className="hidden lg:flex items-center gap-7 text-sm font-medium text-[#6B675C]">
          {renderNavSectionLink('how', 'How it works')}
          {renderNavSectionLink('features', 'Features')}
          {renderNavSectionLink('why-unbrekt', 'Why Unbrekt')}
          {renderNavSectionLink('playground', 'Playground')}
          {renderNavSectionLink('pricing', 'Pricing')}
        </div>

        {/* Right Desktop CTA / Auth State - Visible on >= 1024px */}
        <div className="hidden lg:flex items-center gap-4 shrink-0">
          {isLoggedIn ? (
            <>
              <span className="text-xs font-mono text-[#6B675C] truncate max-w-[180px]">
                {user?.email}
              </span>
              <Link
                to="/app"
                className="inline-flex items-center gap-1.5 rounded-md py-2 px-4 bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] text-xs font-bold font-mono uppercase tracking-wider transition-colors whitespace-nowrap shrink-0"
              >
                <span>Dashboard</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </Link>
              <button
                type="button"
                onClick={logout}
                className="text-xs text-[#6B675C] hover:text-[#0D0D0C] font-mono cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                Log out
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="text-xs font-semibold text-[#0D0D0C] hover:text-[#1F5A3A] transition-colors whitespace-nowrap shrink-0"
              >
                Log in
              </Link>
              <Link
                to="/signup"
                className="rounded-md py-2 px-4 bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] text-xs font-bold font-mono uppercase tracking-wider transition-colors whitespace-nowrap shrink-0"
              >
                Start free
              </Link>
            </>
          )}
        </div>

        {/* Mobile & Tablet Hamburger Toggle (< 1024px) */}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileMenuOpen}
          className="lg:hidden p-2 text-[#0D0D0C] cursor-pointer"
        >
          {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
      </div>

      {/* Mobile & Tablet Menu Drawer & Full Page Backdrop Blur (< 1024px) */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <>
            {/* Full-screen Backdrop Blur */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden fixed inset-0 top-[62px] bg-[#0D0D0C]/40 backdrop-blur-xl z-40"
              aria-hidden="true"
            />

            {/* Menu Container */}
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="lg:hidden absolute top-full left-0 right-0 w-full bg-[#FAF9F5] border-b border-[#DCD8CB] px-6 py-6 flex flex-col gap-4 shadow-2xl z-50 max-h-[calc(100vh-62px)] overflow-y-auto"
            >
            <div className="flex flex-col gap-3 text-sm">
              {renderNavSectionLink('how', 'How it works', true)}
              {renderNavSectionLink('features', 'Features', true)}
              {renderNavSectionLink('why-unbrekt', 'Why Unbrekt', true)}
              {renderNavSectionLink('playground', 'Playground', true)}
              {renderNavSectionLink('pricing', 'Pricing', true)}
            </div>

            <div className="pt-4 border-t border-[#DCD8CB] flex flex-col gap-2.5">
              {isLoggedIn ? (
                <>
                  <div className="text-xs font-mono text-[#6B675C]">
                    Signed in as {user?.email}
                  </div>
                  <Link
                    to="/app"
                    onClick={() => setMobileMenuOpen(false)}
                    className="text-center py-2.5 rounded-md bg-[#C8F031] font-semibold text-xs text-[#0D0D0C]"
                  >
                    Go to Dashboard
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      logout();
                      setMobileMenuOpen(false);
                    }}
                    className="text-center py-2 text-xs text-[#6B675C]"
                  >
                    Log out
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="text-center py-2 text-xs font-semibold text-[#0D0D0C]"
                  >
                    Log in
                  </Link>
                  <Link
                    to="/signup"
                    onClick={() => setMobileMenuOpen(false)}
                    className="block text-center py-2.5 rounded-md bg-[#C8F031] font-semibold text-xs text-[#0D0D0C]"
                  >
                    Start free
                  </Link>
                </>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
    </nav>
  );
}