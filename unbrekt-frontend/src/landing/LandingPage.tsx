import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import NavBar from './components/NavBar';
import HeroSection from './sections/hero/HeroSection';
import LivePlaygroundSection from './sections/playground/LivePlaygroundSection';
import SystemTopologySection from './sections/topology/SystemTopologySection';
import ScopeSection from './sections/scope/ScopeSection';
import GetStarted from './sections/get-started/GetStarted';
import PricingSection from './sections/pricing/PricingSection';
import ContactSection from './sections/contact/ContactSection';
import FinalCta from './sections/final-cta/FinalCta';
import Footer from './components/Footer';

/** Top-level landing page assembling all editorial sections in sequential order. */
export default function LandingPage() {
  const { hash } = useLocation();

  useEffect(() => {
    if (!hash) return;
    const targetId = hash.replace(/^#/, '');
    const element = document.getElementById(targetId);
    if (element) {
      setTimeout(() => {
        element.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }, [hash]);

  return (
    <div className="min-h-screen bg-[#F3F1EA] text-[#0D0D0C] selection:bg-[#C8F031] selection:text-[#0D0D0C]">
      {/* Sticky Navigation Bar */}
      <NavBar />

      <main>
        {/* 1. Hero Section with Instant "200 OK vs Broken Agent" Visual Proof */}
        <HeroSection />

        {/* 2. Live No-Signup Security & Schema Playground (Try in 5 seconds) */}
        <LivePlaygroundSection />

        {/* 3. Interactive Pipeline Map (Diff, Blast Radius & How It Works) */}
        <SystemTopologySection />

        {/* 4. Why Unbrekt: Manual AI Checks vs Always-On Monitoring */}
        <ScopeSection />

        {/* 5. Get Started CLI Scanner & Security Pillars */}
        <GetStarted />

        {/* 6. Pricing Plans with Toggle */}
        <PricingSection />

        {/* 11. Contact Inquiry Form */}
        <ContactSection />

        {/* 12. Final Call-to-Action Banner */}
        <FinalCta />
      </main>

      {/* 13. Minimalist Editorial Footer */}
      <Footer />
    </div>
  );
}
