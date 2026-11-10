import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { plans as defaultPlans, CURRENCIES, type PlanItem } from './plans';
import { useCurrencyDetection } from './useCurrencyDetection';
import { api } from '../../../shared/lib/api';

/** Editorial pricing table with IP-based auto-currency detection and live Super-Admin dynamic pricing. */
export default function PricingSection() {
  const [isAnnual, setIsAnnual] = useState(true);
  const { currency } = useCurrencyDetection();
  const [dynamicPlans, setDynamicPlans] = useState<any[] | null>(null);

  useEffect(() => {
    api<{ plans?: any[] }>('/billing/config')
      .then((res) => {
        if (Array.isArray(res?.plans) && res.plans.length > 0) {
          setDynamicPlans(res.plans);
        }
      })
      .catch(() => {});
  }, []);

  const plans: PlanItem[] = useMemo(() => {
    if (!dynamicPlans) return defaultPlans;
    return defaultPlans.map((basePlan) => {
      const matched = dynamicPlans.find(
        (dp) => dp.id === basePlan.name.toLowerCase() || dp.name?.toLowerCase() === basePlan.name.toLowerCase()
      );
      if (!matched) return basePlan;

      const isEnterprise = basePlan.name.toLowerCase() === 'enterprise';
      return {
        ...basePlan,
        name: matched.name || basePlan.name,
        limits: matched.limitsText || basePlan.limits,
        isPick: typeof matched.isPick === 'boolean' ? matched.isPick : basePlan.isPick,
        features: Array.isArray(matched.features)
          ? matched.features.map((t: string) => ({ text: t }))
          : basePlan.features,
        pricing: {
          ...basePlan.pricing,
          INR: isEnterprise
            ? basePlan.pricing.INR
            : {
                monthly: matched.pricing?.inr?.monthly ?? basePlan.pricing.INR.monthly,
                annual: matched.pricing?.inr?.annual ?? basePlan.pricing.INR.annual
              },
          USD: isEnterprise
            ? basePlan.pricing.USD
            : {
                monthly: matched.pricing?.usd?.monthly ?? basePlan.pricing.USD.monthly,
                annual: matched.pricing?.usd?.annual ?? basePlan.pricing.USD.annual
              }
        }
      };
    });
  }, [dynamicPlans]);

  return (
    <section id="pricing" className="py-20 sm:py-24 bg-[#F3F1EA] border-b border-[#DCD8CB]">
      <div className="max-w-7xl mx-auto px-6">
        {/* Header & Controls */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-12"
        >
          <div>
            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-[#0D0D0C] font-sans">
              Predictable Plans Built for Scale
            </h2>
            <p className="text-sm sm:text-base text-[#6B675C] mt-2 font-medium">
              Start free with your primary MCP server, upgrade as your agent fleet expands.
            </p>
          </div>

          {/* Monthly / Annual Billing Toggle */}
          <div className="flex items-center gap-3 bg-white p-1.5 rounded-lg border border-[#DCD8CB] self-start lg:self-end shadow-xs">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => setIsAnnual(false)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                !isAnnual
                  ? 'bg-[#0D0D0C] text-[#F3F1EA] shadow-xs'
                  : 'text-[#6B675C] hover:text-[#0D0D0C]'
              }`}
            >
              Monthly
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => setIsAnnual(true)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all flex items-center gap-1.5 cursor-pointer ${
                isAnnual
                  ? 'bg-[#0D0D0C] text-[#F3F1EA] shadow-xs'
                  : 'text-[#6B675C] hover:text-[#0D0D0C]'
              }`}
            >
              <span>Annual</span>
              <span className="bg-[#C8F031] text-[#0D0D0C] text-[10px] font-bold px-1.5 py-0.2 rounded">
                -20%
              </span>
            </motion.button>
          </div>
        </motion.div>

        {/* Pricing Rows Table (Desktop) & Cards (Mobile) */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: 0.1 }}
          className="rounded-xl border border-[#DCD8CB] overflow-hidden bg-white shadow-sm divide-y divide-[#DCD8CB]"
        >
          {plans.map((p, idx) => {
            const planPricing = p.pricing[currency];
            const rawPrice = isAnnual ? planPricing.annual : planPricing.monthly;
            const symbol = CURRENCIES[currency].symbol;

            const displayPrice =
              typeof rawPrice === 'number'
                ? rawPrice === 0
                  ? `${symbol}0`
                  : currency === 'INR'
                  ? `${symbol}${rawPrice.toLocaleString('en-IN')}`
                  : `${symbol}${rawPrice.toLocaleString('en-US')}`
                : rawPrice;

            return (
              <div
                key={idx}
                className={`p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6 transition-colors duration-200 ${
                  p.isPick
                    ? 'bg-[#0D0D0C] text-[#F3F1EA]'
                    : 'bg-white hover:bg-[#C8F031]/10 text-[#0D0D0C]'
                }`}
              >
                {/* Plan Name & Tag */}
                <div className="lg:w-44 shrink-0">
                  <div className="flex items-center gap-2.5">
                    <h3 className="font-extrabold text-xl tracking-tight font-sans">
                      {p.name}
                    </h3>
                    {p.isPick && (
                      <span className="font-mono text-[10px] font-bold uppercase tracking-wider bg-[#C8F031] text-[#0D0D0C] px-2 py-0.5 rounded">
                        Popular
                      </span>
                    )}
                  </div>
                </div>

                {/* Price Display */}
                <div className="lg:w-48 shrink-0">
                  <div className="flex flex-col font-mono">
                    <div className="flex items-baseline gap-1">
                      <span className="text-3xl sm:text-4xl font-extrabold tracking-tight">
                        {displayPrice}
                      </span>
                    </div>
                    {typeof rawPrice === 'number' ? (
                      <span className={`text-[11px] ${p.isPick ? 'text-[#A8A59A]' : 'text-[#6B675C]'}`}>
                        {isAnnual ? '/ month, billed annually' : '/ month'}
                      </span>
                    ) : (
                      <span className="text-[11px] text-[#6B675C]">
                        Custom billing terms
                      </span>
                    )}
                  </div>
                </div>

                {/* Limits & Feature Inclusions */}
                <div className="grow">
                  <div
                    className={`font-mono text-xs font-semibold mb-2 ${
                      p.isPick ? 'text-[#C8F031]' : 'text-[#0D0D0C]'
                    }`}
                  >
                    {p.limits}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                    {p.features.map((feat, fIdx) => (
                      <span
                        key={fIdx}
                        className={`inline-flex items-center gap-1.5 ${
                          p.isPick ? 'text-[#C9C6BA]' : 'text-[#5C594F]'
                        }`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-current opacity-60 shrink-0" />
                        <span>{feat.text}</span>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Action CTA */}
                <div className="lg:w-44 shrink-0 flex items-center justify-start lg:justify-end">
                  {p.href.startsWith('#') ? (
                    <a
                      href={p.href}
                      className="inline-flex items-center justify-center w-full lg:w-auto min-w-[145px] whitespace-nowrap px-4 py-2.5 rounded-md font-mono text-xs uppercase tracking-wide font-bold transition-colors bg-white hover:bg-[#C8F031] hover:text-[#0D0D0C] hover:border-[#0D0D0C] text-[#0D0D0C] border border-[#DCD8CB] text-center"
                    >
                      {p.cta}
                    </a>
                  ) : (
                    <Link
                      to={p.href}
                      className={`inline-flex items-center justify-center w-full lg:w-auto min-w-[145px] whitespace-nowrap px-4 py-2.5 rounded-md font-mono text-xs uppercase tracking-wide font-bold transition-colors text-center ${
                        p.isPick
                          ? 'bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C]'
                          : 'bg-white hover:bg-[#C8F031] hover:text-[#0D0D0C] hover:border-[#0D0D0C] text-[#0D0D0C] border border-[#DCD8CB]'
                      }`}
                    >
                      {p.cta}
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </motion.div>

        {/* Note */}
        <p className="font-mono text-xs text-[#6B675C] mt-5">
          * Currency automatically detected based on your IP location ({CURRENCIES[currency].label}). All plans include automated schema snapshots.
        </p>
      </div>
    </section>
  );
}
