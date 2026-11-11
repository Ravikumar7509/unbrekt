import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../../auth/AuthContext';
import { useCurrencyDetection } from '../../landing/sections/pricing/useCurrencyDetection';
import {
  plans as landingPlans,
  clampDiscountPercent,
  computeDiscountedPrice,
  formatPlanCurrency,
  getPlanRank,
  isAscendingUpgrade,
  isDiscountEligiblePlan,
  summarizeDiscountBadge,
  type PlanItem
} from '../../landing/sections/pricing/plans';
import { api } from '../../shared/lib/api';
import { 
  X, 
  Sparkles, 
  ShieldCheck, 
  CreditCard, 
  Zap, 
  ArrowRight, 
  ArrowLeft,
  Check,
  FolderGit2,
  Layers,
  RefreshCw
} from 'lucide-react';
import { Button } from '../../shared/ui/Button';
import { siteConfig } from '../../config/site';

const PLAN_META: Record<string, { tagline: string; projects: string; deps: string; scan: string }> = {
  developer: {
    tagline: 'For solo developers & indie hackers',
    projects: '5 Projects',
    deps: '20 Dependencies',
    scan: 'Hourly Scans'
  },
  team: {
    tagline: 'For fast-growing agent fleets & teams',
    projects: '20 Projects',
    deps: '100 Dependencies',
    scan: '15-Min Scans'
  },
  pro: {
    tagline: 'For high-frequency multi-agent fleets',
    projects: '100 Projects',
    deps: '500 Dependencies',
    scan: '5-Min Scans'
  },
  enterprise: {
    tagline: 'Dedicated VPC, SLA & governance',
    projects: 'Unlimited Projects',
    deps: 'Unlimited Deps',
    scan: 'Real-Time Scans'
  }
};

interface UpgradeModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type Step = 'select_plan' | 'checkout' | 'success';

export function UpgradeModal({ isOpen, onClose }: UpgradeModalProps) {
  const { user, updatePlan } = useAuth();
  const { currency } = useCurrencyDetection();

  const [step, setStep] = useState<Step>('select_plan');
  const [isAnnual, setIsAnnual] = useState(true);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('team');
  const [paymentMethod, setPaymentMethod] = useState<'card' | 'upi'>('card');
  const [utrReference, setUtrReference] = useState('');
  const [verificationStatus, setVerificationStatus] = useState<'completed' | 'pending_approval'>('completed');
  const [isUpgrading, setIsUpgrading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [billingConfig, setBillingConfig] = useState<{
    paymentsEnabled: boolean;
    provider: string;
    upi?: { vpa: string; payeeName: string };
    razorpayKeyId?: string;
    plans?: any[];
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      api<{
        paymentsEnabled: boolean;
        provider: string;
        upi?: { vpa: string; payeeName: string };
        razorpayKeyId?: string;
        plans?: any[];
      }>('/billing/config')
        .then((res) => {
          setBillingConfig(res);
          if (res?.provider === 'upi_qr') {
            setPaymentMethod('upi');
          }
        })
        .catch(() => {});
    }
  }, [isOpen]);

  const currentPlan = (user?.plan || 'free').toLowerCase();
  const currentRank = getPlanRank(currentPlan);

  // Merge live admin pricing from /billing/config if available
  const mergedPlans: PlanItem[] = landingPlans.map((basePlan) => {
    const dp = billingConfig?.plans?.find(
      (item: any) =>
        item.id === basePlan.name.toLowerCase() ||
        item.name?.toLowerCase() === basePlan.name.toLowerCase()
    );
    if (!dp) return basePlan;
    const isEnterprise = basePlan.name.toLowerCase() === 'enterprise';
    const eligible = isDiscountEligiblePlan(dp.id || basePlan.name);
    return {
      ...basePlan,
      limits: dp.limitsText || basePlan.limits,
      monthlyDiscountPercent: eligible
        ? clampDiscountPercent(dp.monthlyDiscountPercent ?? basePlan.monthlyDiscountPercent)
        : 0,
      annualDiscountPercent: eligible
        ? clampDiscountPercent(dp.annualDiscountPercent ?? basePlan.annualDiscountPercent)
        : 0,
      features: Array.isArray(dp.features)
        ? dp.features.map((t: string) => ({ text: t }))
        : basePlan.features,
      pricing: {
        ...basePlan.pricing,
        INR: isEnterprise
          ? basePlan.pricing.INR
          : {
              monthly: dp.pricing?.inr?.monthly ?? basePlan.pricing.INR.monthly,
              annual: dp.pricing?.inr?.annual ?? basePlan.pricing.INR.annual
            },
        USD: isEnterprise
          ? basePlan.pricing.USD
          : {
              monthly: dp.pricing?.usd?.monthly ?? basePlan.pricing.USD.monthly,
              annual: dp.pricing?.usd?.annual ?? basePlan.pricing.USD.annual
            }
      }
    };
  });

  // Find plan details
  const selectablePlans = mergedPlans.filter((p) => p.name.toLowerCase() !== 'free');
  const paidAdjustablePlans = selectablePlans.filter((p) => isDiscountEligiblePlan(p.name));
  const monthlyBadge = summarizeDiscountBadge(
    paidAdjustablePlans.map((p) => p.monthlyDiscountPercent)
  );
  const annualBadge = summarizeDiscountBadge(
    paidAdjustablePlans.map((p) => p.annualDiscountPercent)
  );

  const activeSelectedPlan =
    mergedPlans.find((p) => p.name.toLowerCase() === selectedPlanId.toLowerCase()) ||
    selectablePlans[1]; // default to Team

  const selectedPlanPricing = activeSelectedPlan.pricing[currency] || activeSelectedPlan.pricing.USD;
  const selectedBasePerMonth = isAnnual
    ? selectedPlanPricing.annual
    : selectedPlanPricing.monthly;
  const selectedDiscountPercent = isDiscountEligiblePlan(activeSelectedPlan.name)
    ? clampDiscountPercent(
        isAnnual
          ? activeSelectedPlan.annualDiscountPercent
          : activeSelectedPlan.monthlyDiscountPercent
      )
    : 0;
  const selectedEffectivePerMonth = computeDiscountedPrice(
    selectedBasePerMonth,
    selectedDiscountPercent
  );
  const selectedHasDiscount =
    typeof selectedBasePerMonth === 'number' &&
    selectedBasePerMonth > 0 &&
    selectedDiscountPercent > 0 &&
    typeof selectedEffectivePerMonth === 'number' &&
    selectedEffectivePerMonth < selectedBasePerMonth;
  const selectedBaseTotal =
    typeof selectedBasePerMonth === 'number'
      ? isAnnual
        ? selectedBasePerMonth * 12
        : selectedBasePerMonth
      : 0;
  const selectedFinalTotal =
    typeof selectedEffectivePerMonth === 'number'
      ? isAnnual
        ? selectedEffectivePerMonth * 12
        : selectedEffectivePerMonth
      : 0;
  const selectedSavingsTotal = Math.max(0, selectedBaseTotal - selectedFinalTotal);

  const handleSelectPlan = (planName: string) => {
    if (!isAscendingUpgrade(currentPlan, planName)) {
      return;
    }
    setSelectedPlanId(planName.toLowerCase());
    setStep('checkout');
    setErrorMsg('');
  };

  const handleConfirmUpgrade = async () => {
    if (!isAscendingUpgrade(currentPlan, selectedPlanId)) {
      setErrorMsg('Only upgrades to a higher subscription tier are permitted.');
      return;
    }

    try {
      setIsUpgrading(true);
      setErrorMsg('');

      const orderRes = await api<{ enabled: boolean; orderId?: string; message?: string }>(
        '/billing/create-order',
        {
          method: 'POST',
          body: {
            plan: selectedPlanId.toLowerCase(),
            billingCycle: isAnnual ? 'annual' : 'monthly',
            currency: currency === 'INR' ? 'INR' : 'USD'
          }
        }
      );

      if (!orderRes?.enabled || !orderRes.orderId) {
        setErrorMsg(
          orderRes?.message ||
            `Online checkout is currently managed by the administrator. Contact ${siteConfig.supportEmail} for tier activation.`
        );
        return;
      }

      const refId = utrReference.trim();
      if (!refId || refId.length < 4) {
        setErrorMsg('Please enter your 12-digit UPI UTR or payment reference number to verify.');
        return;
      }

      const verifyRes = await api<{
        success: boolean;
        status: 'completed' | 'pending_approval';
        message?: string;
      }>('/billing/verify', {
        method: 'POST',
        body: {
          orderId: orderRes.orderId,
          paymentId: refId,
          notes: `Upgrade request to ${selectedPlanId}`
        }
      });

      setVerificationStatus(verifyRes.status || 'pending_approval');
      if (verifyRes.status === 'completed') {
        await updatePlan(selectedPlanId.toLowerCase()).catch(() => {});
      }
      setStep('success');
    } catch (err: any) {
      setErrorMsg(err.message || `Upgrade failed. Please contact ${siteConfig.supportEmail}.`);
    } finally {
      setIsUpgrading(false);
    }
  };

  const handleModalClose = () => {
    onClose();
    // Reset state after closing animation
    setTimeout(() => {
      setStep('select_plan');
      setErrorMsg('');
    }, 300);
  };

  if (!isOpen) return null;

  return createPortal(
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={handleModalClose}
          className="fixed inset-0 bg-[#0D0D0C]/60 backdrop-blur-xs"
        />

        {/* Modal Window */}
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 16 }}
          transition={{ duration: 0.2 }}
          className="relative w-full max-w-6xl xl:max-w-7xl max-h-[92vh] flex flex-col bg-white rounded-2xl border border-[#DCD8CB] shadow-2xl overflow-hidden z-10 my-auto"
        >
          {/* Header */}
          <div className="px-5 sm:px-8 py-4 sm:py-5 border-b border-[#DCD8CB] flex items-center justify-between bg-[#F3F1EA]/60 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#0D0D0C] flex items-center justify-center text-[#C8F031] shadow-xs">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-lg font-bold font-sans text-[#0D0D0C]">
                  {step === 'select_plan' && 'Choose Subscription Tier'}
                  {step === 'checkout' && 'Review & Confirm Upgrade'}
                  {step === 'success' && 'Plan Upgraded Successfully!'}
                </h3>
                <p className="text-xs text-[#6B675C] font-mono">
                  Current Workspace Tier: <span className="font-bold uppercase text-[#0D0D0C]">{currentPlan}</span>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleModalClose}
              className="p-1.5 rounded-lg text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#DCD8CB]/50 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* STEP 1: Select Plan */}
          {step === 'select_plan' && (
            <div className="p-6 sm:p-8 space-y-6 max-h-[82vh] overflow-y-auto">
              {/* Billing Cycle Switcher */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pb-3 border-b border-[#DCD8CB]/50">
                <div>
                  <h4 className="text-sm font-bold text-[#0D0D0C] font-sans">
                    Flexible Billing Cycles
                  </h4>
                  <p className="text-xs text-[#6B675C] font-mono">
                    {annualBadge && monthlyBadge
                      ? `Switch or cancel anytime. Save ${annualBadge.replace('-', '')} on Annual & ${monthlyBadge.replace('-', '')} on Monthly plans.`
                      : annualBadge
                      ? `Switch or cancel anytime. Annual commitment saves ${annualBadge.replace('-', '')} across eligible tiers.`
                      : monthlyBadge
                      ? `Switch or cancel anytime. Monthly promotional discount (${monthlyBadge.replace('-', '')}) active.`
                      : 'Switch or cancel anytime. Flexible monthly and annual billing across all tiers.'}
                  </p>
                </div>

                <div className="inline-flex items-center gap-1 p-1 bg-[#F3F1EA] rounded-xl border border-[#DCD8CB] shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setIsAnnual(false)}
                    className={`px-3.5 py-1.5 text-xs font-mono font-semibold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                      !isAnnual
                        ? 'bg-[#0D0D0C] text-[#F3F1EA] shadow-xs'
                        : 'text-[#6B675C] hover:text-[#0D0D0C]'
                    }`}
                  >
                    <span>Monthly</span>
                    {monthlyBadge && (
                      <span className="bg-[#C8F031] text-[#0D0D0C] text-[10px] font-mono font-black px-1.5 py-0.5 rounded shadow-2xs">
                        {monthlyBadge}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAnnual(true)}
                    className={`px-3.5 py-1.5 text-xs font-mono font-semibold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                      isAnnual
                        ? 'bg-[#0D0D0C] text-[#F3F1EA] shadow-xs'
                        : 'text-[#6B675C] hover:text-[#0D0D0C]'
                    }`}
                  >
                    <span>Annual</span>
                    {annualBadge && (
                      <span className="bg-[#C8F031] text-[#0D0D0C] text-[10px] font-mono font-black px-1.5 py-0.5 rounded shadow-2xs">
                        Save {annualBadge.replace('-', '')}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* Plans Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 xl:gap-5 items-stretch pt-4 pb-2">
                {selectablePlans.map((p) => {
                  const planId = p.name.toLowerCase();
                  const tierRank = getPlanRank(planId);
                  const isCurrent = tierRank === currentRank;
                  const isLowerTier = tierRank < currentRank;
                  const isHigherTier = tierRank > currentRank;
                  const pricing = p.pricing[currency] || p.pricing.USD;
                  const basePrice = isAnnual ? pricing.annual : pricing.monthly;
                  const discountEligible = isDiscountEligiblePlan(p.name);
                  const activeDiscount = discountEligible
                    ? clampDiscountPercent(
                        isAnnual ? p.annualDiscountPercent : p.monthlyDiscountPercent
                      )
                    : 0;
                  const price = computeDiscountedPrice(basePrice, activeDiscount);
                  const hasDiscount =
                    typeof basePrice === 'number' &&
                    basePrice > 0 &&
                    activeDiscount > 0 &&
                    typeof price === 'number' &&
                    price < basePrice;

                  const meta = PLAN_META[planId] || {
                    tagline: 'Custom configuration for enterprises',
                    projects: 'Custom Projects',
                    deps: 'Custom Dependencies',
                    scan: 'Continuous Scans'
                  };

                  const formattedOriginalPrice = formatPlanCurrency(basePrice, currency);
                  const formattedPrice = formatPlanCurrency(price, currency);

                  const isPopular = Boolean(p.isPick && isHigherTier);

                  return (
                    <div
                      key={p.name}
                      className={`relative rounded-2xl p-5 xl:p-6 flex flex-col justify-between transition-all duration-200 select-none ${
                        isPopular
                          ? 'bg-[#0D0D0C] text-[#F3F1EA] border-2 border-[#C8F031] shadow-2xl ring-4 ring-[#C8F031]/15 transform lg:-translate-y-1.5'
                          : isCurrent
                          ? 'bg-white text-[#0D0D0C] border-2 border-[#0D0D0C]/35 shadow-sm'
                          : isLowerTier
                          ? 'bg-[#FAF9F6] text-[#0D0D0C] border border-[#DCD8CB]/80 opacity-85'
                          : 'bg-white text-[#0D0D0C] border border-[#DCD8CB] hover:border-[#0D0D0C]/40 shadow-xs hover:shadow-xl'
                      }`}
                    >
                      {/* Recommended / Popular Floating Badge */}
                      {isPopular && (
                        <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 z-10">
                          <span className="inline-flex items-center gap-1.5 bg-[#C8F031] text-[#0D0D0C] text-[10px] font-mono font-black uppercase tracking-wider px-3.5 py-1 rounded-full shadow-md border border-[#0D0D0C]/10 whitespace-nowrap">
                            <Sparkles className="w-3 h-3 text-[#0D0D0C]" />
                            <span>Recommended</span>
                          </span>
                        </div>
                      )}

                      <div className="space-y-4 flex-1 flex flex-col">
                        {/* Header: Name & Tagline */}
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="font-sans font-extrabold text-xl tracking-tight">
                              {p.name}
                            </h4>
                            {isCurrent && (
                              <span className="text-[10px] font-mono uppercase bg-[#C8F031] text-[#0D0D0C] font-black px-2 py-0.5 rounded shadow-2xs">
                                Current
                              </span>
                            )}
                          </div>
                          <p className={`text-xs font-sans mt-1 leading-snug min-h-[34px] flex items-center ${isPopular ? 'text-[#A8A59A]' : 'text-[#6B675C]'}`}>
                            {meta.tagline}
                          </p>
                        </div>

                        {/* Price Display */}
                        <div className="pt-3 border-t border-[#DCD8CB]/25">
                          {hasDiscount && (
                            <div className="flex items-center gap-2 mb-1 font-mono">
                              <span className={`text-xs line-through ${isPopular ? 'text-[#8E8B80]' : 'text-[#7A766B]'}`}>
                                {formattedOriginalPrice}
                              </span>
                              <span className="bg-[#C8F031] text-[#0D0D0C] text-[10px] font-black px-1.5 py-0.5 rounded">
                                {activeDiscount}% OFF
                              </span>
                            </div>
                          )}
                          <div className="flex items-baseline gap-1.5 flex-nowrap">
                            <span className="font-mono text-3xl xl:text-4xl font-black tracking-tight leading-none text-current">
                              {formattedPrice}
                            </span>
                            {typeof price === 'number' && (
                              <span className={`text-xs font-mono font-medium whitespace-nowrap ${isPopular ? 'text-[#A8A59A]' : 'text-[#6B675C]'}`}>
                                / month
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono mt-1 whitespace-nowrap text-[#8E8B80]">
                            {typeof price === 'number'
                              ? isAnnual
                                ? hasDiscount
                                  ? `billed yearly (save ${activeDiscount}%)`
                                  : 'billed yearly'
                                : hasDiscount
                                ? `billed monthly (${activeDiscount}% off)`
                                : 'billed monthly'
                              : 'Custom billing terms'}
                          </div>
                        </div>

                        {/* Resource Capacity Strip (Clean single-line metric rows with zero wrap) */}
                        <div
                          className={`p-3 rounded-xl border text-xs font-mono space-y-2 ${
                            isPopular
                              ? 'bg-white/5 border-white/10'
                              : 'bg-[#F9F8F5] border-[#E8E5DC]'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <div className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${
                              isPopular ? 'bg-white/10 text-[#C8F031]' : 'bg-[#0D0D0C]/5 text-[#0D0D0C]'
                            }`}>
                              <FolderGit2 className="w-3 h-3" />
                            </div>
                            <span className={`font-semibold whitespace-nowrap ${isPopular ? 'text-white' : 'text-[#0D0D0C]'}`}>
                              {meta.projects}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <div className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${
                              isPopular ? 'bg-white/10 text-[#C8F031]' : 'bg-[#0D0D0C]/5 text-[#0D0D0C]'
                            }`}>
                              <Layers className="w-3 h-3" />
                            </div>
                            <span className={`font-semibold whitespace-nowrap ${isPopular ? 'text-[#C8F031]' : 'text-[#1F5A3A]'}`}>
                              {meta.deps}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <div className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${
                              isPopular ? 'bg-white/10 text-[#C8F031]' : 'bg-[#0D0D0C]/5 text-[#0D0D0C]'
                            }`}>
                              <RefreshCw className="w-3 h-3" />
                            </div>
                            <span className={`font-semibold whitespace-nowrap ${isPopular ? 'text-white' : 'text-[#0D0D0C]'}`}>
                              {meta.scan}
                            </span>
                          </div>
                        </div>

                        {/* Features Inclusions */}
                        <div className="space-y-2 pt-2 border-t border-[#DCD8CB]/25 flex-1">
                          <span className={`text-[10px] font-mono uppercase tracking-wider font-bold block ${isPopular ? 'text-[#A8A59A]' : 'text-[#6B675C]'}`}>
                            Included Features:
                          </span>
                          <ul className="space-y-2">
                            {p.features.map((feat, fIdx) => (
                              <li key={fIdx} className="flex items-start gap-2 text-xs">
                                <div className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                                  isPopular ? 'bg-[#C8F031]/20 text-[#C8F031]' : 'bg-[#E3EFE7] text-[#1F5A3A]'
                                }`}>
                                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                                </div>
                                <span className={`leading-snug ${isPopular ? 'text-[#DCD8CB]' : 'text-[#5C594F]'}`}>
                                  {feat.text}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      {/* CTA Action Button — strictly ascending upgrades only */}
                      <div className="pt-4 mt-4 border-t border-[#DCD8CB]/25">
                        {isCurrent ? (
                          <button
                            type="button"
                            disabled
                            className={`w-full py-2.5 px-4 text-xs font-mono uppercase tracking-wider font-bold rounded-xl cursor-not-allowed text-center ${
                              isPopular
                                ? 'bg-white/10 text-[#C9C6BA]'
                                : 'bg-[#DCD8CB]/40 text-[#5C594F]'
                            }`}
                          >
                            Current Plan
                          </button>
                        ) : isLowerTier ? (
                          <div className="w-full py-2.5 px-4 text-xs font-mono uppercase tracking-wider font-semibold rounded-xl border border-[#DCD8CB] bg-[#F3F1EA]/70 text-[#8E8B80] text-center cursor-default">
                            Included in Plan
                          </div>
                        ) : typeof price === 'number' ? (
                          <button
                            type="button"
                            onClick={() => handleSelectPlan(p.name)}
                            className={`w-full py-2.5 px-4 text-xs font-mono uppercase tracking-wider font-bold rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-all shadow-xs ${
                              isPopular
                                ? 'bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] hover:shadow-md hover:scale-[1.01] active:scale-[0.99]'
                                : 'bg-[#0D0D0C] hover:bg-[#262522] text-[#F3F1EA] hover:shadow-md hover:scale-[1.01] active:scale-[0.99]'
                            }`}
                          >
                            <span>Upgrade to {p.name}</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <a
                            href={`mailto:${siteConfig.supportEmail}?subject=Enterprise%20Tier%20Inquiry`}
                            className="w-full py-2.5 px-4 text-xs font-mono uppercase tracking-wider font-bold rounded-xl border border-[#0D0D0C] bg-white hover:bg-[#0D0D0C] hover:text-[#F3F1EA] text-[#0D0D0C] flex items-center justify-center gap-2 transition-all text-center cursor-pointer shadow-xs hover:scale-[1.01] active:scale-[0.99]"
                          >
                            <span>Contact Sales</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* STEP 2: Checkout / Review */}
          {step === 'checkout' && (
            <div className="p-6 sm:p-8 space-y-6 max-h-[80vh] overflow-y-auto">
              {errorMsg && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg font-mono">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Left: Order Summary */}
                <div className="rounded-xl border border-[#DCD8CB] p-5 bg-[#F3F1EA] space-y-4">
                  <h4 className="text-xs font-bold font-mono uppercase tracking-wider text-[#6B675C]">
                    Order Summary
                  </h4>

                  <div className="flex items-start justify-between pb-3 border-b border-[#DCD8CB]">
                    <div>
                      <h5 className="font-sans font-extrabold text-base text-[#0D0D0C]">
                        {activeSelectedPlan.name} Tier
                      </h5>
                      <p className="text-xs text-[#6B675C] font-mono">
                        {isAnnual
                          ? selectedHasDiscount
                            ? `Annual Billing (-${selectedDiscountPercent}%)`
                            : 'Annual Billing'
                          : selectedHasDiscount
                          ? `Monthly Billing (-${selectedDiscountPercent}%)`
                          : 'Monthly Billing'}
                      </p>
                    </div>

                    <div className="text-right font-mono">
                      {selectedHasDiscount && typeof selectedBasePerMonth === 'number' && (
                        <div className="text-xs line-through text-[#8E8B80]">
                          {formatPlanCurrency(selectedBasePerMonth, currency)}/mo
                        </div>
                      )}
                      <div className="font-extrabold text-lg text-[#0D0D0C]">
                        {typeof selectedEffectivePerMonth === 'number'
                          ? `${formatPlanCurrency(selectedEffectivePerMonth, currency)}/mo`
                          : selectedEffectivePerMonth}
                      </div>
                    </div>
                  </div>

                  {/* Quotas & discount breakdown */}
                  <div className="space-y-2 text-xs font-mono">
                    {selectedHasDiscount && (
                      <>
                        <div className="flex justify-between text-[#6B675C]">
                          <span>Base Price ({isAnnual ? '12 months' : '1 month'}):</span>
                          <span className="text-[#0D0D0C]">
                            {formatPlanCurrency(selectedBaseTotal, currency)}
                          </span>
                        </div>
                        <div className="flex justify-between text-[#1F5A3A]">
                          <span>Applied Discount (-{selectedDiscountPercent}%):</span>
                          <span className="font-bold">
                            -{formatPlanCurrency(selectedSavingsTotal, currency)}
                          </span>
                        </div>
                      </>
                    )}
                    <div className="flex justify-between text-[#6B675C]">
                      <span>Resource Limits:</span>
                      <span className="font-bold text-[#0D0D0C]">{activeSelectedPlan.limits}</span>
                    </div>
                    <div className="flex justify-between text-[#6B675C]">
                      <span>Instant Activation:</span>
                      <span className="font-bold text-[#1F5A3A]">Immediate</span>
                    </div>
                    <div className="flex justify-between text-[#6B675C]">
                      <span>Auto-Renewal:</span>
                      <span className="text-[#0D0D0C]">Cancel anytime in settings</span>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#DCD8CB] flex items-center justify-between font-mono">
                    <span className="text-sm font-bold text-[#0D0D0C]">Total Due Today</span>
                    <span className="text-xl font-extrabold text-[#0D0D0C]">
                      {formatPlanCurrency(selectedFinalTotal, currency)}
                    </span>
                  </div>
                </div>

                {/* Right: Payment Simulation */}
                <div className="space-y-4">
                  <h4 className="text-xs font-bold font-mono uppercase tracking-wider text-[#6B675C]">
                    Payment Details
                  </h4>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('card')}
                      className={`flex-1 py-2 px-3 rounded-lg border text-xs font-mono font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                        paymentMethod === 'card'
                          ? 'border-[#0D0D0C] bg-[#0D0D0C] text-[#F3F1EA]'
                          : 'border-[#DCD8CB] bg-white text-[#6B675C] hover:border-[#0D0D0C]'
                      }`}
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>Credit / Debit Card</span>
                    </button>

                    {currency === 'INR' && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('upi')}
                        className={`flex-1 py-2 px-3 rounded-lg border text-xs font-mono font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                          paymentMethod === 'upi'
                            ? 'border-[#0D0D0C] bg-[#0D0D0C] text-[#F3F1EA]'
                            : 'border-[#DCD8CB] bg-white text-[#6B675C] hover:border-[#0D0D0C]'
                        }`}
                      >
                        <Zap className="w-3.5 h-3.5 text-[#C8F031]" />
                        <span>UPI / QR</span>
                      </button>
                    )}
                  </div>

                  {paymentMethod === 'card' ? (
                    <div className="space-y-3 p-4 rounded-xl border border-[#DCD8CB] bg-white">
                      <div>
                        <label className="text-[11px] font-mono text-[#6B675C] block mb-1">
                          Card Number (Test Simulation)
                        </label>
                        <input
                          type="text"
                          readOnly
                          value="•••• •••• •••• 4242 (Stripe Test)"
                          className="w-full text-xs font-mono bg-[#F3F1EA] px-3 py-2 rounded-lg border border-[#DCD8CB] text-[#0D0D0C] cursor-not-allowed"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-[11px] font-mono text-[#6B675C] block mb-1">
                            Expires
                          </label>
                          <input
                            type="text"
                            readOnly
                            value="12 / 28"
                            className="w-full text-xs font-mono bg-[#F3F1EA] px-3 py-2 rounded-lg border border-[#DCD8CB] text-[#0D0D0C] cursor-not-allowed"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-mono text-[#6B675C] block mb-1">
                            CVC
                          </label>
                          <input
                            type="text"
                            readOnly
                            value="•••"
                            className="w-full text-xs font-mono bg-[#F3F1EA] px-3 py-2 rounded-lg border border-[#DCD8CB] text-[#0D0D0C] cursor-not-allowed"
                          />
                        </div>
                      </div>

                      <div className="pt-1">
                        <label className="text-[11px] font-mono text-[#0D0D0C] font-bold block mb-1">
                          Transaction Reference / Receipt ID *
                        </label>
                        <input
                          type="text"
                          value={utrReference}
                          onChange={(e) => setUtrReference(e.target.value)}
                          placeholder="Enter 12-digit UTR or Transaction Ref ID"
                          className="w-full text-xs font-mono bg-white px-3 py-2 rounded-lg border border-[#0D0D0C] text-[#0D0D0C] focus:outline-none"
                        />
                      </div>

                      <div className="flex items-center gap-2 text-[11px] text-[#1F5A3A] font-mono pt-1">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Verified server-side payment audit</span>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl border border-[#DCD8CB] bg-[#F3F1EA] space-y-3 font-mono">
                      <p className="text-xs text-[#0D0D0C] font-bold text-center">
                        UPI Payment &amp; UTR Verification
                      </p>
                      <div className="bg-white p-3 rounded-lg border border-[#DCD8CB] space-y-1 text-left text-xs">
                        <div className="flex justify-between">
                          <span className="text-[#6B675C]">UPI ID / VPA:</span>
                          <span className="font-bold text-[#0D0D0C] select-all">
                            {billingConfig?.upi?.vpa || siteConfig.supportEmail}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#6B675C]">Payee:</span>
                          <span className="font-semibold text-[#0D0D0C]">
                            {billingConfig?.upi?.payeeName || siteConfig.company}
                          </span>
                        </div>
                      </div>
                      <div>
                        <label className="text-[11px] font-mono text-[#0D0D0C] font-bold block mb-1">
                          12-Digit UPI UTR / Reference No. *
                        </label>
                        <input
                          type="text"
                          value={utrReference}
                          onChange={(e) => setUtrReference(e.target.value)}
                          placeholder="e.g. 431518920411"
                          className="w-full text-xs font-mono bg-white px-3 py-2 rounded-lg border border-[#0D0D0C] text-[#0D0D0C] focus:outline-none"
                        />
                      </div>
                      <p className="text-[11px] text-[#6B675C] text-center">
                        Pay via GPay, PhonePe, Paytm, or BHIM and enter your 12-digit UTR for verification.
                      </p>
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex items-center gap-3 pt-2">
                    <Button
                      variant="outline"
                      onClick={() => setStep('select_plan')}
                      disabled={isUpgrading}
                      className="text-xs py-2.5 px-4 font-mono flex items-center gap-1.5"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back</span>
                    </Button>

                    <Button
                      variant="primary"
                      onClick={handleConfirmUpgrade}
                      disabled={isUpgrading}
                      className="flex-1 text-xs py-2.5 px-4 font-mono uppercase tracking-wider font-bold flex items-center justify-center gap-2"
                    >
                      {isUpgrading ? (
                        <>
                          <div className="w-3.5 h-3.5 border-2 border-[#0D0D0C] border-t-transparent rounded-full animate-spin" />
                          <span>Submitting Verification...</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Submit &amp; Verify {activeSelectedPlan.name}</span>
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: Success Screen */}
          {step === 'success' && (
            <div className="p-8 sm:p-12 text-center space-y-6">
              <div className="w-16 h-16 bg-[#C8F031] text-[#0D0D0C] rounded-2xl flex items-center justify-center mx-auto shadow-md">
                <Sparkles className="w-8 h-8" />
              </div>

              <div className="space-y-2 max-w-md mx-auto">
                <h4 className="text-2xl font-extrabold font-sans text-[#0D0D0C]">
                  {verificationStatus === 'completed'
                    ? `Welcome to ${activeSelectedPlan.name} Tier!`
                    : `${activeSelectedPlan.name} Upgrade Submitted!`}
                </h4>
                <p className="text-xs text-[#6B675C] font-mono leading-relaxed">
                  {verificationStatus === 'completed'
                    ? 'Your workspace subscription has been upgraded and your new quota limits are active immediately:'
                    : 'Your payment UTR reference has been queued for Super-Admin verification. Your tier capacities will unlock automatically upon approval:'}
                </p>
              </div>

              {/* Unlocked limits pill */}
              <div className="inline-flex items-center gap-3 bg-[#F3F1EA] border border-[#DCD8CB] rounded-xl px-5 py-3 font-mono text-xs text-[#0D0D0C]">
                <ShieldCheck className="w-4 h-4 text-[#1F5A3A]" />
                <span className="font-semibold">{activeSelectedPlan.limits}</span>
              </div>

              <div>
                <Button
                  variant="primary"
                  onClick={handleModalClose}
                  className="py-2.5 px-6 font-mono text-xs uppercase tracking-wider font-bold mx-auto"
                >
                  Go to Workspace Settings
                </Button>
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  );
}
