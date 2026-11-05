import HeroText from './HeroText';
import { DependencyGraphBg } from '../../../shared/ui/DependencyGraphBg';

/** Clean editorial Hero section container with background Dependency Graph. */
export default function HeroSection() {
  return (
    <section className="relative overflow-hidden bg-[#F3F1EA] border-b border-[#DCD8CB] min-h-[calc(100vh-62px)] flex flex-col justify-center items-center py-16 sm:py-24">
      {/* Background Animated Dependency Graph with Scanning Beam - Hidden below 1024px (lg) with 0.6 opacity */}
      <DependencyGraphBg variant="hero" className="hidden lg:block opacity-60" />

      {/* Hero Headline & CTAs */}
      <HeroText />
    </section>
  );
}
