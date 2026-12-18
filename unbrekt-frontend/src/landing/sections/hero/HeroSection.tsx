import HeroText from './HeroText';
import { DependencyGraphBg } from '../../../shared/ui/DependencyGraphBg';

/** Clean editorial Hero section container with subtle background graph and instant visual proof. */
export default function HeroSection() {
  return (
    <section className="relative overflow-x-clip bg-[#F3F1EA] border-b border-[#DCD8CB] py-14 sm:py-20">
      {/* Subtle Background Dependency Graph */}
      <DependencyGraphBg variant="hero" className="hidden lg:block opacity-25" />

      {/* Hero Headline, CTAs & Instant Visual Proof */}
      <HeroText />
    </section>
  );
}
