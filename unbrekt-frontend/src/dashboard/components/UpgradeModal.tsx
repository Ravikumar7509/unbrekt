import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../../auth/AuthContext';
import { triggerSync } from '../hooks/useApi';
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
import { usePublicConfig } from '../../shared/hooks/usePublicConfig';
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
  RefreshCw,
  ExternalLink,
  Mail
} from 'lucide-react';
import { Button } from '../../shared/ui/Button';
import { siteConfig } from '../../config/site';
import { useToast } from '../../shared/ui/useToast';

interface BillingPlanConfig {
  id: string;
  name?: string;
  maxProjects?: number;
  maxDependencies?: number;
  scanIntervalMinutes?: number;
  limitsText?: string;
  monthlyDiscountPercent?: number;
  annualDiscountPercent?: number;
  features?: string[];
  pricing?: {
    inr?: { monthly?: number; annual?: number };
    usd?: { monthly?: number; annual?: number };
  };
}

interface BillingConfigResponse {
  paymentsEnabled: boolean;
  provider: 'upi_qr' | 'razorpay' | 'stripe' | 'manual' | string;
  upi?: { vpa: string; payeeName: string; configured?: boolean };
  razorpayKeyId?: string | null;
  stripePublishableKey?: string | null;
  plans?: BillingPlanConfig[];
}

function formatScanCadence(minutes?: number): string {
  if (!minutes || !Number.isFinite(minutes)) return 'Continuous Scans';
  if (minutes >= 1440 && minutes % 1440 === 0) return 'Daily Scans';
  if (minutes >= 60 && minutes % 60 === 0) {
    const hrs = minutes / 60;
    return hrs === 1 ? 'Hourly Scans' : `Every ${hrs}h Scans`;
  }
  return `${minutes}-Min Scans`;
}

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if ((window as unknown as { Razorpay?: unknown }).Razorpay) return Promise.resolve(true);

  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(true), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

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
    tagline: 'Custom onboarding, SLA & governance',
    projects: 'Custom Projects',
    deps: 'Custom Dependencies',
    scan: '5-Min Scans'
  }
};

interface UpgradeModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type Step = 'select_plan' | 'checkout' | 'success';

export function UpgradeModal({ isOpen, onClose }: UpgradeModalProps) {
  const { user, applySession, refreshUser } = useAuth();
  const { publicConfig } = usePublicConfig();
  const { currency } = useCurrencyDetection();
  const toast = useToast();
  const supportEmail = publicConfig.supportEmail || siteConfig.supportEmail;

  const [step, setStep] = useState<Step>('select_plan');
  const [isAnnual, setIsAnnual] = useState(true);
  const [billingMode, setBillingMode] = useState<'one_time' | 'recurring'>('one_time');
  const [selectedPlanId, setSelectedPlanId] = useState<string>('team');
  const [utrReference, setUtrReference] = useState('');
  const [verificationStatus, setVerificationStatus] = useState<'completed' | 'pending_approval'>('completed');
  const [isUpgrading, setIsUpgrading] = useState(false);
  const [billingConfig, setBillingConfig] = useState<BillingConfigResponse | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    api<BillingConfigResponse>('/billing/config')
      .then((res) => {
        if (!cancelled) {
          setBillingConfig(res);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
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

  const activeProvider = billingConfig?.provider || 'upi_qr';
  const paymentsEnabled = billingConfig?.paymentsEnabled ?? false;
  const supportsRecurring = activeProvider === 'stripe' || activeProvider === 'razorpay';
  const effectiveBillingMode: 'one_time' | 'recurring' = supportsRecurring ? billingMode : 'one_time';

  const checkoutCurrency: 'INR' | 'USD' = currency === 'INR' ? 'INR' : 'USD';
  const activeSelectedPlan =
    mergedPlans.find((p) => p.name.toLowerCase() === selectedPlanId.toLowerCase()) ||
    selectablePlans[1]; // default to Team

  const selectedPlanPricing =
    activeSelectedPlan.pricing[checkoutCurrency] || activeSelectedPlan.pricing.USD;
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

  const previewUpiUrl =
    activeProvider === 'upi_qr' &&
    checkoutCurrency === 'INR' &&
    billingConfig?.upi?.vpa &&
    selectedFinalTotal > 0
      ? `upi://pay?pa=${encodeURIComponent(billingConfig.upi.vpa)}&pn=${encodeURIComponent(
          billingConfig.upi.payeeName || siteConfig.company
        )}&am=${selectedFinalTotal}&tn=${encodeURIComponent(
          `${siteConfig.name} ${activeSelectedPlan.name} Tier`
        )}&cu=INR`
      : '';

  const handleSelectPlan = (planName: string) => {
    if (!isAscendingUpgrade(currentPlan, planName)) {
      return;
    }
    setSelectedPlanId(planName.toLowerCase());
    setStep('checkout');
  };

  const handleConfirmUpgrade = async () => {
    if (!isAscendingUpgrade(currentPlan, selectedPlanId)) {
      toast.error('Only upgrades to a higher subscription tier are permitted.');
      return;
    }

    if (!paymentsEnabled) {
      toast.error(
        `Online checkout is currently invitation-only. Contact ${supportEmail} for tier activation.`
      );
      return;
    }

    if (activeProvider === 'upi_qr' || activeProvider === 'manual') {
      const refId = utrReference.trim();
      if (!refId || refId.length < 4) {
        toast.error(
          activeProvider === 'upi_qr'
            ? 'Please enter your 12-digit UPI UTR or payment reference number to verify.'
            : 'Please enter your transaction / invoice reference number to verify.'
        );
        return;
      }
    }

    let handoffToExternalModal = false;

    try {
      setIsUpgrading(true);

      const orderRes = await api<{
        enabled: boolean;
        orderId?: string;
        razorpayOrderId?: string | null;
        razorpaySubscriptionId?: string | null;
        razorpayKeyId?: string | null;
        stripeCheckoutUrl?: string | null;
        billingMode?: 'one_time' | 'recurring';
        amount?: number;
        currency?: string;
        provider?: string;
        message?: string;
      }>('/billing/create-order', {
        method: 'POST',
        body: {
          plan: selectedPlanId.toLowerCase(),
          billingCycle: isAnnual ? 'annual' : 'monthly',
          currency: checkoutCurrency,
          billingMode: effectiveBillingMode
        }
      });

      if (!orderRes?.enabled || !orderRes.orderId) {
        toast.error(
          orderRes?.message ||
            `Online checkout is currently managed by the administrator. Contact ${supportEmail} for tier activation.`
        );
        return;
      }

      const providerForOrder = orderRes.provider || activeProvider;

      // Provider 1: Razorpay Checkout Modal (Supports both One-Time Order & Recurring Subscription)
      if (providerForOrder === 'razorpay') {
        const keyId = orderRes.razorpayKeyId || billingConfig?.razorpayKeyId;
        if (!keyId || (!orderRes.razorpayOrderId && !orderRes.razorpaySubscriptionId)) {
          toast.error(`Razorpay checkout is not configured on the server. Contact ${supportEmail}.`);
          return;
        }

        const loaded = await loadRazorpayScript();
        const RazorpayCtor = (window as unknown as { Razorpay?: any }).Razorpay;
        if (!loaded || !RazorpayCtor) {
          toast.error('Unable to load Razorpay Checkout script. Please check your connection or try again.');
          return;
        }

        handoffToExternalModal = true;
        const rzpOptions: Record<string, any> = {
          key: keyId,
          name: siteConfig.name,
          description: `${activeSelectedPlan.name} Tier (${isAnnual ? 'Annual' : 'Monthly'}${
            orderRes.razorpaySubscriptionId ? ' · Auto-Renew' : ''
          })`,
          prefill: {
            name: user?.name || '',
            email: user?.email || ''
          },
          theme: { color: '#0D0D0C' },
          modal: {
            ondismiss: () => {
              if (mountedRef.current) setIsUpgrading(false);
            }
          },
          handler: async (response: {
            razorpay_payment_id: string;
            razorpay_signature?: string;
          }) => {
            try {
              const verifyRes = await api<{
                success: boolean;
                status: 'completed' | 'pending_approval';
                csrfToken?: string;
                user?: any;
              }>('/billing/verify', {
                method: 'POST',
                body: {
                  orderId: orderRes.orderId,
                  paymentId: response.razorpay_payment_id,
                  signature: response.razorpay_signature,
                  notes: `Razorpay checkout for ${selectedPlanId} (${
                    orderRes.razorpaySubscriptionId ? 'recurring' : 'one_time'
                  })`
                }
              });

              if (!mountedRef.current) return;
              setVerificationStatus(verifyRes.status || 'completed');
              if (verifyRes.csrfToken || verifyRes.user) {
                applySession({ user: verifyRes.user, csrfToken: verifyRes.csrfToken });
              } else {
                await refreshUser().catch(() => {});
              }
              triggerSync();
              setStep('success');
            } catch (verifyErr: any) {
              if (mountedRef.current) {
                toast.error(verifyErr?.message || 'Razorpay payment verification failed.');
              }
            } finally {
              if (mountedRef.current) setIsUpgrading(false);
            }
          }
        };

        if (orderRes.razorpaySubscriptionId) {
          rzpOptions.subscription_id = orderRes.razorpaySubscriptionId;
        } else {
          rzpOptions.order_id = orderRes.razorpayOrderId;
          rzpOptions.amount = Math.round((orderRes.amount ?? selectedFinalTotal) * 100);
          rzpOptions.currency = orderRes.currency || checkoutCurrency;
        }

        const rzp = new RazorpayCtor(rzpOptions);

        rzp.on?.('payment.failed', (resp: any) => {
          if (mountedRef.current) {
            toast.error(resp?.error?.description || 'Razorpay payment did not complete.');
            setIsUpgrading(false);
          }
        });

        rzp.open();
        return;
      }

      // Provider 2: Stripe Hosted Checkout Redirect
      if (providerForOrder === 'stripe') {
        const stripeUrl = orderRes.stripeCheckoutUrl;
        let isValidStripeHttpsUrl = false;
        if (stripeUrl) {
          try {
            const parsed = new URL(stripeUrl);
            isValidStripeHttpsUrl = parsed.protocol === 'https:';
          } catch {
            isValidStripeHttpsUrl = false;
          }
        }
        if (!isValidStripeHttpsUrl || !stripeUrl) {
          toast.error('Stripe Checkout URL could not be verified. Please contact support.');
          return;
        }
        window.location.assign(stripeUrl);
        return;
      }

      // Provider 3: UPI QR / Manual Reference Submission
      const refId = utrReference.trim();
      const verifyRes = await api<{
        success: boolean;
        status: 'completed' | 'pending_approval';
        csrfToken?: string;
        user?: any;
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
        if (verifyRes.csrfToken || verifyRes.user) {
          applySession({ user: verifyRes.user, csrfToken: verifyRes.csrfToken });
        } else {
          await refreshUser().catch(() => {});
        }
        triggerSync();
      }
      setStep('success');
    } catch (err: any) {
      toast.error(err?.message || `Upgrade failed. Please contact ${supportEmail}.`);
    } finally {
      if (!handoffToExternalModal && mountedRef.current) {
        setIsUpgrading(false);
      }
    }
  };

  const handleModalClose = () => {
    onClose();
    // Reset state after closing animation
    setTimeout(() => {
      setStep('select_plan');
      setUtrReference('');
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
          <div className="px-5 sm:px-8 py-4 sm:py-5 border-b border-[#DCD8CB] flex items-center justify-between gap-3 bg-[#F3F1EA]/60 shrink-0">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-xl bg-[#0D0D0C] flex items-center justify-center text-[#C8F031] shadow-xs shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-lg font-bold font-sans text-[#0D0D0C] truncate">
                  {step === 'select_plan' && 'Choose Subscription Tier'}
                  {step === 'checkout' && 'Review & Confirm Upgrade'}
                  {step === 'success' && 'Plan Upgraded Successfully!'}
                </h2>
                <p className="text-xs text-[#6B675C] font-mono truncate">
                  Current Workspace Tier: <span className="font-bold uppercase text-[#0D0D0C]">{currentPlan}</span>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleModalClose}
              aria-label="Close upgrade modal"
              className="p-1.5 rounded-lg text-[#6B675C] hover:text-[#0D0D0C] hover:bg-[#DCD8CB]/50 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* STEP 1: Select Plan */}
          {step === 'select_plan' && (
            <div className="p-6 sm:p-8 space-y-6 max-h-[82vh] overflow-y-auto">
              {/* Billing Cycle Switcher */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-[#DCD8CB]/50">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-[#0D0D0C] font-sans">
                    Flexible Billing Cycles
                  </h3>
                  <p className="text-xs text-[#6B675C] font-mono">
                    {annualBadge && monthlyBadge
                      ? `Flexible billing cycles. Save ${annualBadge.replace('-', '')} on Annual & ${monthlyBadge.replace('-', '')} on Monthly plans.`
                      : annualBadge
                      ? `Flexible billing cycles. Annual commitment saves ${annualBadge.replace('-', '')} across eligible tiers.`
                      : monthlyBadge
                      ? `Flexible billing cycles. Monthly promotional discount (${monthlyBadge.replace('-', '')}) active.`
                      : 'Flexible monthly and annual billing across all tiers.'}
                  </p>
                </div>

                <div className="inline-flex items-center gap-1 p-1 bg-[#F3F1EA] rounded-xl border border-[#DCD8CB] shadow-2xs shrink-0 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setIsAnnual(false)}
                    className={`px-3.5 py-1.5 text-xs font-mono font-semibold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                      !isAnnual
                        ? 'bg-[#0D0D0C] text-[#F3F1EA] shadow-xs'
                        : 'text-[#6B675C] hover:text-[#0D0D0C]'
                    }`}
                  >
                    <span>Monthly</span>
                    {monthlyBadge && (
                      <span className="bg-[#C8F031] text-[#0D0D0C] text-[10px] font-mono font-black px-1.5 py-0.5 rounded shadow-2xs whitespace-nowrap">
                        {monthlyBadge}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAnnual(true)}
                    className={`px-3.5 py-1.5 text-xs font-mono font-semibold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                      isAnnual
                        ? 'bg-[#0D0D0C] text-[#F3F1EA] shadow-xs'
                        : 'text-[#6B675C] hover:text-[#0D0D0C]'
                    }`}
                  >
                    <span>Annual</span>
                    {annualBadge && (
                      <span className="bg-[#C8F031] text-[#0D0D0C] text-[10px] font-mono font-black px-1.5 py-0.5 rounded shadow-2xs whitespace-nowrap">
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

                  const liveDp = billingConfig?.plans?.find(
                    (item) =>
                      item.id?.toLowerCase() === planId ||
                      item.name?.toLowerCase() === planId
                  );
                  const fallbackMeta = PLAN_META[planId] || {
                    tagline: 'Custom configuration for enterprises',
                    projects: 'Custom Projects',
                    deps: 'Custom Dependencies',
                    scan: 'Continuous Scans'
                  };
                  const meta = {
                    tagline: fallbackMeta.tagline,
                    projects:
                      planId !== 'enterprise' && typeof liveDp?.maxProjects === 'number'
                        ? `${liveDp.maxProjects} Projects`
                        : fallbackMeta.projects,
                    deps:
                      planId !== 'enterprise' && typeof liveDp?.maxDependencies === 'number'
                        ? `${liveDp.maxDependencies} Dependencies`
                        : fallbackMeta.deps,
                    scan:
                      typeof liveDp?.scanIntervalMinutes === 'number'
                        ? formatScanCadence(liveDp.scanIntervalMinutes)
                        : fallbackMeta.scan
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
                            <Sparkles className="w-3 h-3 text-[#0D0D0C] shrink-0" />
                            <span>Recommended</span>
                          </span>
                        </div>
                      )}

                      <div className="space-y-4 flex-1 flex flex-col">
                        {/* Header: Name & Tagline */}
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="font-sans font-extrabold text-xl tracking-tight truncate min-w-0">
                              {p.name}
                            </h3>
                            {isCurrent && (
                              <span className="text-[10px] font-mono uppercase bg-[#C8F031] text-[#0D0D0C] font-black px-2 py-0.5 rounded shadow-2xs whitespace-nowrap shrink-0">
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
                              <span className="bg-[#C8F031] text-[#0D0D0C] text-[10px] font-black px-1.5 py-0.5 rounded whitespace-nowrap">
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
                            className={`w-full py-2.5 px-4 text-xs font-mono uppercase tracking-wider font-bold rounded-xl cursor-not-allowed text-center whitespace-nowrap ${
                              isPopular
                                ? 'bg-white/10 text-[#C9C6BA]'
                                : 'bg-[#DCD8CB]/40 text-[#5C594F]'
                            }`}
                          >
                            Current Plan
                          </button>
                        ) : isLowerTier ? (
                          <div className="w-full py-2.5 px-4 text-xs font-mono uppercase tracking-wider font-semibold rounded-xl border border-[#DCD8CB] bg-[#F3F1EA]/70 text-[#8E8B80] text-center cursor-default whitespace-nowrap">
                            Included in Plan
                          </div>
                        ) : typeof price === 'number' ? (
                          <button
                            type="button"
                            onClick={() => handleSelectPlan(p.name)}
                            className={`w-full py-2.5 px-4 text-xs font-mono uppercase tracking-wider font-bold rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-all shadow-xs whitespace-nowrap ${
                              isPopular
                                ? 'bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] hover:shadow-md hover:scale-[1.01] active:scale-[0.99]'
                                : 'bg-[#0D0D0C] hover:bg-[#262522] text-[#F3F1EA] hover:shadow-md hover:scale-[1.01] active:scale-[0.99]'
                            }`}
                          >
                            <span>Upgrade to {p.name}</span>
                            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                          </button>
                        ) : (
                          <a
                            href={`mailto:${supportEmail}?subject=Enterprise%20Tier%20Inquiry`}
                            className="w-full py-2.5 px-4 text-xs font-mono uppercase tracking-wider font-bold rounded-xl border border-[#0D0D0C] bg-white hover:bg-[#0D0D0C] hover:text-[#F3F1EA] text-[#0D0D0C] flex items-center justify-center gap-2 transition-all text-center cursor-pointer shadow-xs hover:scale-[1.01] active:scale-[0.99] whitespace-nowrap"
                          >
                            <span>Contact Sales</span>
                            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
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
              {currency !== checkoutCurrency && (
                <div className="p-3 bg-[#FFF8E1] border border-[#A66E00]/30 text-[#7A5200] text-xs rounded-lg font-mono">
                  Note: Displayed {currency} reference pricing settles in {checkoutCurrency} at checkout.
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Left: Order Summary */}
                <div className="rounded-xl border border-[#DCD8CB] p-5 bg-[#F3F1EA] space-y-4 min-w-0">
                  <h3 className="text-xs font-bold font-mono uppercase tracking-wider text-[#6B675C]">
                    Order Summary
                  </h3>

                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#DCD8CB]">
                    <div className="min-w-0 flex-1">
                      <h4 className="font-sans font-extrabold text-base text-[#0D0D0C] truncate">
                        {activeSelectedPlan.name} Tier
                      </h4>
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

                    <div className="text-right font-mono shrink-0">
                      {selectedHasDiscount && typeof selectedBasePerMonth === 'number' && (
                        <div className="text-xs line-through text-[#8E8B80]">
                          {formatPlanCurrency(selectedBasePerMonth, checkoutCurrency)}/mo
                        </div>
                      )}
                      <div className="font-extrabold text-lg text-[#0D0D0C] whitespace-nowrap">
                        {typeof selectedEffectivePerMonth === 'number'
                          ? `${formatPlanCurrency(selectedEffectivePerMonth, checkoutCurrency)}/mo`
                          : selectedEffectivePerMonth}
                      </div>
                    </div>
                  </div>

                  {/* Quotas & discount breakdown */}
                  <div className="space-y-2 text-xs font-mono">
                    {selectedHasDiscount && (
                      <>
                        <div className="flex justify-between gap-2 text-[#6B675C]">
                          <span>Base Price ({isAnnual ? '12 months' : '1 month'}):</span>
                          <span className="text-[#0D0D0C] shrink-0">
                            {formatPlanCurrency(selectedBaseTotal, checkoutCurrency)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2 text-[#1F5A3A]">
                          <span>Applied Discount (-{selectedDiscountPercent}%):</span>
                          <span className="font-bold shrink-0">
                            -{formatPlanCurrency(selectedSavingsTotal, checkoutCurrency)}
                          </span>
                        </div>
                      </>
                    )}
                    <div className="flex justify-between gap-2 text-[#6B675C]">
                      <span>Resource Limits:</span>
                      <span className="font-bold text-[#0D0D0C] text-right">{activeSelectedPlan.limits}</span>
                    </div>
                    <div className="flex justify-between gap-2 text-[#6B675C]">
                      <span>Activation:</span>
                      <span className="font-bold text-[#1F5A3A] text-right">
                        {!paymentsEnabled
                          ? 'Administrator / Invitation-only'
                          : activeProvider === 'razorpay' || activeProvider === 'stripe'
                          ? 'Instant upon gateway verification'
                          : 'Upon payment reference review'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 text-[#6B675C]">
                      <span>Renewal Model:</span>
                      <span className="font-bold text-[#0D0D0C] text-right">
                        {effectiveBillingMode === 'recurring'
                          ? `Auto-Renewing (${isAnnual ? 'Annual' : 'Monthly'})`
                          : 'One-Time Period Pass (No auto-renew)'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 text-[#6B675C]">
                      <span>Billing Management:</span>
                      <span className="text-[#0D0D0C] text-right">
                        {effectiveBillingMode === 'recurring'
                          ? 'Self-serve cancel in Settings anytime'
                          : `Support & receipts: ${supportEmail}`}
                      </span>
                    </div>
                  </div>

                  {supportsRecurring && (
                    <div className="pt-3 border-t border-[#DCD8CB] space-y-2">
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#6B675C] block">
                        Choose Renewal Mode ({activeProvider === 'stripe' ? 'Stripe' : 'Razorpay'})
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setBillingMode('one_time')}
                          className={`p-2.5 rounded-lg border text-left font-mono text-[11px] transition-all cursor-pointer ${
                            effectiveBillingMode === 'one_time'
                              ? 'bg-[#0D0D0C] text-[#F3F1EA] border-[#0D0D0C]'
                              : 'bg-white text-[#6B675C] border-[#DCD8CB] hover:border-[#0D0D0C]'
                          }`}
                        >
                          <div className="font-bold">One-Time Pass</div>
                          <div className={`text-[10px] mt-0.5 ${effectiveBillingMode === 'one_time' ? 'text-[#C9C6BA]' : 'text-[#8E8B80]'}`}>
                            Single {isAnnual ? 'year' : 'month'}, no auto-debit
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => setBillingMode('recurring')}
                          className={`p-2.5 rounded-lg border text-left font-mono text-[11px] transition-all cursor-pointer ${
                            effectiveBillingMode === 'recurring'
                              ? 'bg-[#0D0D0C] text-[#C8F031] border-[#0D0D0C]'
                              : 'bg-white text-[#6B675C] border-[#DCD8CB] hover:border-[#0D0D0C]'
                          }`}
                        >
                          <div className="font-bold">Auto-Renew</div>
                          <div className={`text-[10px] mt-0.5 ${effectiveBillingMode === 'recurring' ? 'text-[#DCD8CB]' : 'text-[#8E8B80]'}`}>
                            Cancel anytime in Settings
                          </div>
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="pt-3 border-t border-[#DCD8CB] flex items-center justify-between gap-2 font-mono">
                    <span className="text-sm font-bold text-[#0D0D0C]">
                      Total Due Today ({checkoutCurrency})
                    </span>
                    <span className="text-xl font-extrabold text-[#0D0D0C] whitespace-nowrap">
                      {formatPlanCurrency(selectedFinalTotal, checkoutCurrency)}
                    </span>
                  </div>
                </div>

                {/* Right: Live Payment Gateway UX */}
                <div className="space-y-4 min-w-0">
                  <h3 className="text-xs font-bold font-mono uppercase tracking-wider text-[#6B675C]">
                    Payment Details
                  </h3>

                  {!paymentsEnabled ? (
                    <div className="p-4 rounded-xl border border-[#DCD8CB] bg-[#F3F1EA] space-y-3 font-mono text-xs">
                      <p className="font-bold text-[#0D0D0C]">
                        Invitation-Only / Assisted Billing Active
                      </p>
                      <p className="text-[#6B675C] leading-relaxed">
                        Self-serve online checkout is currently disabled by the workspace administrator. Contact our billing team to activate your {activeSelectedPlan.name} tier immediately.
                      </p>
                      <a
                        href={`mailto:${supportEmail}?subject=${encodeURIComponent(
                          `${siteConfig.name} ${activeSelectedPlan.name} Tier Upgrade (${user?.email || ''})`
                        )}`}
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0D0D0C] text-[#C8F031] font-bold hover:bg-[#262522] transition-colors whitespace-nowrap"
                      >
                        <Mail className="w-3.5 h-3.5 shrink-0" />
                        <span>Email {supportEmail}</span>
                      </a>
                    </div>
                  ) : activeProvider === 'razorpay' ? (
                    <div className="p-4 rounded-xl border border-[#DCD8CB] bg-[#F3F1EA] space-y-3 font-mono">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#0D0D0C]">
                        <CreditCard className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                        <span>Razorpay Secure Checkout</span>
                      </div>
                      <p className="text-xs text-[#6B675C] leading-relaxed">
                        {effectiveBillingMode === 'recurring'
                          ? 'Authorize recurring Razorpay subscription billing with automatic renewal. You can disable auto-renew anytime from Workspace Settings.'
                          : 'Pay securely once via UPI, Credit/Debit Cards, NetBanking, or Wallets. Your subscription tier activates automatically right after payment verification.'}
                      </p>
                      <div className="flex items-center gap-2 text-[11px] text-[#1F5A3A] pt-1">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>Verified Razorpay checkout &amp; instant plan activation</span>
                      </div>
                    </div>
                  ) : activeProvider === 'stripe' ? (
                    <div className="p-4 rounded-xl border border-[#DCD8CB] bg-[#F3F1EA] space-y-3 font-mono">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#0D0D0C]">
                        <CreditCard className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                        <span>Stripe Hosted Checkout</span>
                      </div>
                      <p className="text-xs text-[#6B675C] leading-relaxed">
                        {effectiveBillingMode === 'recurring'
                          ? `You will be redirected to Stripe subscription checkout in ${checkoutCurrency}. Renewals sync automatically and can be canceled anytime in Settings.`
                          : `You will be redirected to Stripe's secure one-time checkout page in ${checkoutCurrency}, then returned directly to Workspace Settings.`}
                      </p>
                      <div className="flex items-center gap-2 text-[11px] text-[#1F5A3A] pt-1">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>Verified Stripe checkout &amp; instant plan activation</span>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl border border-[#DCD8CB] bg-[#F3F1EA] space-y-3 font-mono">
                      <div className="flex items-center justify-center gap-2 text-xs text-[#0D0D0C] font-bold">
                        <Zap className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                        <span>
                          {activeProvider === 'upi_qr'
                            ? 'UPI Payment & UTR Verification'
                            : 'Manual Invoice / Bank Transfer Verification'}
                        </span>
                      </div>
                      {activeProvider === 'upi_qr' && (
                        <div className="bg-white p-3 rounded-lg border border-[#DCD8CB] space-y-1.5 text-left text-xs">
                          <div className="flex justify-between gap-2">
                            <span className="text-[#6B675C]">UPI ID / VPA:</span>
                            <span className="font-bold text-[#0D0D0C] select-all break-all text-right">
                              {billingConfig?.upi?.vpa || 'Contact support for UPI VPA'}
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-[#6B675C]">Payee:</span>
                            <span className="font-semibold text-[#0D0D0C] text-right">
                              {billingConfig?.upi?.payeeName || siteConfig.company}
                            </span>
                          </div>
                          {previewUpiUrl && (
                            <div className="pt-1.5 border-t border-[#DCD8CB]/60">
                              <a
                                href={previewUpiUrl}
                                className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#1F5A3A] hover:underline"
                              >
                                <ExternalLink className="w-3 h-3 shrink-0" />
                                <span>Open UPI Payment App</span>
                              </a>
                            </div>
                          )}
                        </div>
                      )}
                      <div>
                        <label htmlFor="upgrade-utr-input" className="text-[11px] font-mono text-[#0D0D0C] font-bold block mb-1">
                          {activeProvider === 'upi_qr'
                            ? '12-Digit UPI UTR / Reference No. *'
                            : 'Transaction Reference / Receipt ID *'}
                        </label>
                        <input
                          id="upgrade-utr-input"
                          type="text"
                          value={utrReference}
                          onChange={(e) => setUtrReference(e.target.value)}
                          placeholder={
                            activeProvider === 'upi_qr'
                              ? 'e.g. 431518920411'
                              : 'Enter transfer or invoice reference'
                          }
                          className="w-full text-xs font-mono bg-white px-3 py-2 rounded-lg border border-[#0D0D0C] text-[#0D0D0C] focus:outline-none"
                        />
                      </div>
                      <p className="text-[11px] text-[#6B675C] text-center">
                        {activeProvider === 'upi_qr'
                          ? 'Pay via GPay, PhonePe, Paytm, or BHIM and submit your 12-digit UTR for verification.'
                          : `Submit your bank or wire reference after completing transfer. Need help? Contact ${supportEmail}.`}
                      </p>
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 pt-2">
                    <Button
                      variant="outline"
                      onClick={() => setStep('select_plan')}
                      disabled={isUpgrading}
                      className="text-xs py-2.5 px-4 font-mono flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                      <span>Back</span>
                    </Button>

                    {paymentsEnabled && (
                      <Button
                        variant="primary"
                        onClick={handleConfirmUpgrade}
                        disabled={isUpgrading}
                        className="flex-1 text-xs py-2.5 px-4 font-mono uppercase tracking-wider font-bold flex items-center justify-center gap-2 whitespace-nowrap"
                      >
                        {isUpgrading ? (
                          <>
                            <div className="w-3.5 h-3.5 border-2 border-[#0D0D0C] border-t-transparent rounded-full animate-spin shrink-0" />
                            <span>
                              {activeProvider === 'stripe'
                                ? 'Redirecting to Stripe...'
                                : activeProvider === 'razorpay'
                                ? 'Initializing Razorpay...'
                                : 'Submitting Verification...'}
                            </span>
                          </>
                        ) : (
                          <>
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {activeProvider === 'razorpay'
                                ? `Pay ${formatPlanCurrency(selectedFinalTotal, checkoutCurrency)} via Razorpay`
                                : activeProvider === 'stripe'
                                ? `Continue to Stripe (${formatPlanCurrency(selectedFinalTotal, checkoutCurrency)})`
                                : `Submit & Verify ${activeSelectedPlan.name}`}
                            </span>
                          </>
                        )}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: Success Screen */}
          {step === 'success' && (
            <div className="p-8 sm:p-12 text-center space-y-6 overflow-y-auto">
              <div className="w-16 h-16 bg-[#C8F031] text-[#0D0D0C] rounded-2xl flex items-center justify-center mx-auto shadow-md">
                <Sparkles className="w-8 h-8" />
              </div>

              <div className="space-y-2 max-w-md mx-auto">
                <h3 className="text-2xl font-extrabold font-sans text-[#0D0D0C]">
                  {verificationStatus === 'completed'
                    ? `Welcome to ${activeSelectedPlan.name} Tier!`
                    : `${activeSelectedPlan.name} Upgrade Submitted!`}
                </h3>
                <p className="text-xs text-[#6B675C] font-mono leading-relaxed">
                  {verificationStatus === 'completed'
                    ? 'Your workspace subscription has been upgraded and your new quota limits are active immediately:'
                    : 'Your payment UTR reference has been queued for Super-Admin verification. Your tier capacities will unlock automatically upon approval:'}
                </p>
              </div>

              {/* Unlocked limits pill */}
              <div className="inline-flex items-center gap-3 bg-[#F3F1EA] border border-[#DCD8CB] rounded-xl px-5 py-3 font-mono text-xs text-[#0D0D0C]">
                <ShieldCheck className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                <span className="font-semibold">{activeSelectedPlan.limits}</span>
              </div>

              <div>
                <Button
                  variant="primary"
                  onClick={handleModalClose}
                  className="py-2.5 px-6 font-mono text-xs uppercase tracking-wider font-bold mx-auto whitespace-nowrap"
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
