import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowRight } from 'lucide-react';

/** Full-width acid-lime banner driving final signup conversion. */
export default function FinalCta() {
  return (
    <section className="py-20 sm:py-24 bg-[#F3F1EA]">
      <div className="max-w-7xl mx-auto px-6">
        <motion.div
          initial={{ opacity: 0, y: 24, scale: 0.98 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
          className="rounded-2xl bg-[#C8F031] p-8 sm:p-12 lg:p-14 flex flex-col lg:flex-row lg:items-center justify-between gap-8 shadow-sm relative overflow-hidden"
        >
          <div className="max-w-xl relative z-10">
            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-[#0D0D0C] font-sans leading-tight">
              Find out what changed before your users do.
            </h2>
            <p className="text-base sm:text-lg text-[#0D0D0C]/80 mt-3 font-medium">
              Join engineering teams keeping production AI agents resilient against upstream schema drift.
            </p>
          </div>

          <div className="shrink-0 relative z-10">
            <motion.div
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.96 }}
            >
              <Link
                to="/signup"
                className="inline-flex items-center gap-2 px-7 py-4 rounded-md bg-[#0D0D0C] hover:bg-[#2A2B31] text-[#F3F1EA] font-mono text-xs uppercase tracking-wider font-bold transition-all shadow-md"
              >
                <span>Start monitoring free</span>
                <ArrowRight className="w-4 h-4 text-[#C8F031]" />
              </Link>
            </motion.div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
