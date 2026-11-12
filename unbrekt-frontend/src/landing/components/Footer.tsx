import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { siteConfig } from '../../config/site';
import { BrandLogo } from '../../shared/ui/BrandLogo';

const CURRENT_YEAR = new Date().getFullYear();

/** Minimalist editorial footer with Product, Resources, and Legal & Compliance links. */
export default function Footer() {
  const { isLoggedIn } = useAuth();
  const location = useLocation();
  const isOnLanding = location.pathname === '/' || location.pathname === '/landing';

  const handleAnchorClick = (id: string) => {
    if (id === 'diff') {
      window.dispatchEvent(new CustomEvent('unbrekt:topology-tab', { detail: 'diff' }));
    } else if (id === 'how') {
      window.dispatchEvent(new CustomEvent('unbrekt:topology-tab', { detail: 'overview' }));
    }
  };

  const renderSectionLink = (id: string, label: string) => {
    if (isOnLanding) {
      return (
        <a
          href={`#${id}`}
          onClick={() => handleAnchorClick(id)}
          className="hover:text-[#0D0D0C] transition-colors"
        >
          {label}
        </a>
      );
    }

    return (
      <Link
        to={isLoggedIn ? `/landing#${id}` : `/#${id}`}
        className="hover:text-[#0D0D0C] transition-colors"
      >
        {label}
      </Link>
    );
  };

  return (
    <footer className="bg-[#F3F1EA] border-t border-[#DCD8CB] py-14 text-sm text-[#6B675C]">
      <div className="max-w-7xl mx-auto px-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-8 lg:gap-10 mb-12">
          {/* Brand Info */}
          <div className="sm:col-span-2 lg:col-span-2 space-y-3">
            <Link to={isOnLanding ? '/' : isLoggedIn ? '/landing' : '/'} className="inline-flex group">
              <BrandLogo size="md" />
            </Link>
            <p className="text-sm text-[#6B675C] max-w-sm leading-relaxed">
              {siteConfig.description}
            </p>
            <p className="font-mono text-xs text-[#0D0D0C]">
              Built for production AI engineering teams · {siteConfig.url.replace(/^https?:\/\//, '')}
            </p>
          </div>

          {/* Product Links */}
          <div className="space-y-3">
            <div className="font-mono text-xs uppercase tracking-wider text-[#0D0D0C] font-semibold">
              Product
            </div>
            <ul className="space-y-2 text-xs font-medium">
              <li>{renderSectionLink('features', 'Features')}</li>
              <li>{renderSectionLink('how', 'How it works')}</li>
              <li>{renderSectionLink('diff', 'Diff Viewer')}</li>
              <li>{renderSectionLink('blast-radius', 'Blast Radius')}</li>
              <li>
                <Link to="/pricing" className="hover:text-[#0D0D0C] transition-colors">
                  Pricing
                </Link>
              </li>
            </ul>
          </div>

          {/* Resources Links */}
          <div className="space-y-3">
            <div className="font-mono text-xs uppercase tracking-wider text-[#0D0D0C] font-semibold">
              Resources
            </div>
            <ul className="space-y-2 text-xs font-medium">
              <li>
                <Link to={`${siteConfig.links.docs}#quickstart`} className="hover:text-[#0D0D0C] transition-colors">
                  Quickstart Guide
                </Link>
              </li>
              <li>
                <Link to={siteConfig.links.docs} className="hover:text-[#0D0D0C] transition-colors">
                  Documentation
                </Link>
              </li>
              <li>
                <Link to={`${siteConfig.links.docs}#cli`} className="hover:text-[#0D0D0C] transition-colors">
                  CLI Scanner
                </Link>
              </li>
              <li>
                <Link to={`${siteConfig.links.docs}#protocols`} className="hover:text-[#0D0D0C] transition-colors">
                  Supported Protocols
                </Link>
              </li>
              <li>
                <Link to={`${siteConfig.links.docs}#risk-engine`} className="hover:text-[#0D0D0C] transition-colors">
                  Drift &amp; Risk Rules
                </Link>
              </li>
            </ul>
          </div>

          {/* Legal & Compliance Links */}
          <div className="space-y-3">
            <div className="font-mono text-xs uppercase tracking-wider text-[#0D0D0C] font-semibold">
              Legal &amp; Compliance
            </div>
            <ul className="space-y-2 text-xs font-medium">
              <li><Link to="/about" className="hover:text-[#0D0D0C] transition-colors">About Us</Link></li>
              <li><Link to="/contact" className="hover:text-[#0D0D0C] transition-colors">Contact Us</Link></li>
              <li><Link to="/privacy" className="hover:text-[#0D0D0C] transition-colors">Privacy Policy</Link></li>
              <li><Link to="/terms" className="hover:text-[#0D0D0C] transition-colors">Terms &amp; Conditions</Link></li>
              <li><Link to="/refund-policy" className="hover:text-[#0D0D0C] transition-colors">Refund &amp; Cancellation</Link></li>
            </ul>
          </div>
        </div>

        <div className="pt-8 border-t border-[#DCD8CB] flex flex-col sm:flex-row items-center justify-between gap-4 font-mono text-xs text-[#6B675C]">
          <div>© {CURRENT_YEAR} {siteConfig.company}. All rights reserved.</div>
        </div>
      </div>
    </footer>
  );
}
