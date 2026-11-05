import DiffViewer from './DiffViewer';
import { siteConfig } from '../../../config/site';

/** Section showcasing the terminal diff viewer with schema change analysis. */
export default function DiffExample() {
  return (
    <section id="diff" className="py-20 sm:py-28 bg-[#F3F1EA] border-b border-[#DCD8CB]">
      <div className="max-w-7xl mx-auto px-6 text-center">
        {/* Section Label */}
        <p className="font-mono text-xs uppercase tracking-widest text-[#1F5A3A] font-semibold mb-3 flex items-center justify-center gap-2">
          <span className="w-5 h-[1px] bg-[#1F5A3A] inline-block" />
          <span>EXAMPLE · A BREAKING CHANGE, CAUGHT</span>
          <span className="w-5 h-[1px] bg-[#1F5A3A] inline-block" />
        </p>

        {/* Heading */}
        <h2 className="text-3xl sm:text-5xl font-extrabold uppercase tracking-tight text-[#0D0D0C] mb-4 font-sans">
          Catch breaking tool changes before agents fail.
        </h2>
        <p className="text-base text-[#6B675C] max-w-xl mx-auto mb-12">
          {siteConfig.name} pinpoints the exact parameter, type or schema differences across snapshots and links them directly to downstream agents.
        </p>

        {/* Diff Viewer Component */}
        <DiffViewer />
      </div>
    </section>
  );
}
