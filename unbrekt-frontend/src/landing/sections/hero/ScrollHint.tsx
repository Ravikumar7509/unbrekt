import React from 'react';
import { ArrowDown } from 'lucide-react';

/** Bouncing scroll hint button guiding visitors to the terminal diff viewer. */
export default function ScrollHint() {
  const handleScroll = (e: React.MouseEvent) => {
    e.preventDefault();
    const target = document.getElementById('diff') || document.querySelector('#diff');
    if (target) {
      target.scrollIntoView({ behavior: 'smooth' });
    } else {
      window.scrollBy({ top: window.innerHeight * 0.85, behavior: 'smooth' });
    }
  };

  return (
    <div className="absolute bottom-2 sm:bottom-4 left-1/2 -translate-x-1/2 z-20 flex justify-center">
      <button
        type="button"
        onClick={handleScroll}
        className="inline-flex items-center gap-2 font-mono text-[10px] sm:text-xs uppercase tracking-widest text-[#6B675C] hover:text-[#0D0D0C] transition-all duration-200 group cursor-pointer py-1.5 px-3 sm:py-2 sm:px-4 rounded-full hover:bg-white/80 active:scale-95 select-none"
        aria-label="Scroll to next section"
      >
        <span>SCROLL</span>
        <ArrowDown className="w-3 h-3 sm:w-3.5 sm:h-3.5 group-hover:translate-y-0.5 transition-transform animate-bounce" />
      </button>
    </div>
  );
}
