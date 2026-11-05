import { Link } from 'react-router-dom';
import { siteConfig } from '../../config/site';

/** Minimalist editorial footer with dynamic branding and link columns. */
export default function Footer() {
  return (
    <footer className="bg-[#F3F1EA] border-t border-[#DCD8CB] py-14 text-sm text-[#6B675C]">
      <div className="max-w-7xl mx-auto px-6">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-10 mb-12">
          {/* Brand Info */}
          <div className="md:col-span-2 space-y-3">
            <Link to="/" className="inline-flex items-center gap-2">
              <span className="w-3.5 h-3.5 bg-[#C8F031] rounded-xs inline-block" />
              <span className="font-extrabold text-lg tracking-tight uppercase font-sans text-[#0D0D0C]">
                {siteConfig.name}
              </span>
            </Link>
            <p className="text-sm text-[#6B675C] max-w-sm leading-relaxed">
              {siteConfig.description}
            </p>
            <p className="font-mono text-xs text-[#0D0D0C]">
              Built for production AI engineering teams.
            </p>
          </div>

          {/* Product Links */}
          <div className="space-y-3">
            <div className="font-mono text-xs uppercase tracking-wider text-[#0D0D0C] font-semibold">
              Product
            </div>
            <ul className="space-y-2 text-xs font-medium">
              <li><a href="#how" className="hover:text-[#0D0D0C] transition-colors">How it works</a></li>
              <li><a href="#diff" className="hover:text-[#0D0D0C] transition-colors">Diff Viewer</a></li>
              <li><a href="#pricing" className="hover:text-[#0D0D0C] transition-colors">Pricing</a></li>
              <li><a href={siteConfig.links.docs} target="_blank" rel="noreferrer" className="hover:text-[#0D0D0C] transition-colors">Documentation ↗</a></li>
            </ul>
          </div>

          {/* Company Links */}
          <div className="space-y-3">
            <div className="font-mono text-xs uppercase tracking-wider text-[#0D0D0C] font-semibold">
              Company
            </div>
            <ul className="space-y-2 text-xs font-medium">
              <li><a href="#contact" className="hover:text-[#0D0D0C] transition-colors">Contact</a></li>
              <li><a href={`mailto:${siteConfig.supportEmail}`} className="hover:text-[#0D0D0C] transition-colors">{siteConfig.supportEmail}</a></li>
            </ul>
          </div>

          {/* Legal Links */}
          <div className="space-y-3">
            <div className="font-mono text-xs uppercase tracking-wider text-[#0D0D0C] font-semibold">
              Legal
            </div>
            <ul className="space-y-2 text-xs font-medium">
              <li><Link to="/privacy" className="hover:text-[#0D0D0C] transition-colors">Privacy Policy</Link></li>
              <li><Link to="/terms" className="hover:text-[#0D0D0C] transition-colors">Terms of Service</Link></li>
              <li><Link to="/privacy" className="hover:text-[#0D0D0C] transition-colors">Security Standards</Link></li>
            </ul>
          </div>
        </div>

        <div className="pt-8 border-t border-[#DCD8CB] flex flex-col sm:flex-row items-center justify-between gap-4 font-mono text-xs text-[#6B675C]">
          <div>© {new Date().getFullYear()} {siteConfig.name}. All rights reserved.</div>
          <div className="flex items-center gap-6">
            <span>Status: {siteConfig.links.status}</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
