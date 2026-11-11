import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { siteConfig } from '../../../config/site';

/** Central hero headlines, badges, and primary action buttons. */
export default function HeroText() {
  return (
    <div className="relative z-10 max-w-4xl mx-auto px-4 text-center py-4 sm:py-8 pointer-events-none">

     
      {/* Main Title */}
      <motion.h1
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, delay: 0.1, ease: 'easeOut' }}
        className="font-extrabold uppercase tracking-tight text-[#0D0D0C] text-3xl sm:text-5xl md:text-6xl lg:text-7xl leading-[1.06] sm:leading-[1.04] mb-4 sm:mb-6 font-sans max-w-[15ch] mx-auto select-none"
      >
        Know what{' '}
        <span className="relative inline-block">
          <span className="relative z-10">changed</span>
          <motion.span
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 0.5, delay: 0.4, ease: 'easeOut' }}
            className="absolute left-[-0.05em] right-[-0.05em] bottom-[0.08em] h-[0.22em] bg-[#C8F031] z-0 rounded-xs -rotate-0.5 origin-left"
          />
        </span>{' '}
        before your AI agent{' '}
        <span className="text-[#D8341B] animate-pulseGlow">breaks.</span>
      </motion.h1>

      {/* Lead Text */}
      <motion.p
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, delay: 0.2, ease: 'easeOut' }}
        className="text-[#6B675C] text-sm sm:text-lg md:text-xl max-w-xl sm:max-w-2xl mx-auto leading-relaxed mb-6 sm:mb-10 font-normal"
      >
        {siteConfig.name} is the MCP Security Firewall &amp; Contract Drift Guard—scanning remote HTTP/SSE and local CLI stdio tool schemas, blocking hidden tool-poisoning rug-pulls at runtime, and opening verified fixes via GitHub PRs.
      </motion.p>

      {/* Action Buttons */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, delay: 0.3, ease: 'easeOut' }}
        className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4 w-full sm:w-auto max-w-xs sm:max-w-none mx-auto pointer-events-auto"
      >
        <div className="w-full sm:w-auto">
          <Link
            to="/signup"
            className="w-full sm:w-auto inline-flex items-center justify-center whitespace-nowrap px-6 sm:px-7 py-3 sm:py-3.5 rounded-md bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] font-semibold text-sm transition-colors duration-150 cursor-pointer shadow-xs font-sans"
          >
            Start Monitoring Free
          </Link>
        </div>

        <div className="w-full sm:w-auto">
          <a
            href="#playground"
            className="w-full sm:w-auto inline-flex items-center justify-center whitespace-nowrap px-6 sm:px-7 py-3 sm:py-3.5 rounded-md bg-transparent hover:bg-white text-[#0D0D0C] border border-[#DCD8CB] hover:border-[#1F5A3A] font-semibold text-sm transition-colors duration-150 font-sans"
          >
            Try Live Scanner
          </a>
        </div>
      </motion.div>
    </div>
  );
}
