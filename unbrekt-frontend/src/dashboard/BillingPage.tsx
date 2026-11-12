import { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { triggerSync } from './hooks/useApi';
import { useCurrencyDetection } from '../landing/sections/pricing/useCurrencyDetection';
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
} from '../landing/sections/pricing/plans';
import { api } from '../shared/lib/api';
import { usePublicConfig } from '../shared/hooks/usePublicConfig';
import {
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
  Mail,
  AlertTriangle,
  Globe
} from 'lucide-react';
import { Button } from '../shared/ui/Button';
import { siteConfig } from '../config/site';
import { useToast } from '../shared/ui/useToast';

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
      existing.addEventListener(
        'load',
        () => resolve(Boolean((window as unknown as { Razorpay?: unknown }).Razorpay)),
        { once: true }
      );
      existing.addEventListener(
        'error',
        () => {
          existing.remove();
          resolve(false);
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean((window as unknown as { Razorpay?: unknown }).Razorpay));
    script.onerror = () => {
      script.remove();
      resolve(false);
    };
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

type Step = 'select_plan' | 'checkout' | 'success';

/** Dedicated full-page Subscription Plans & Payment Checkout screen inside the Dashboard. */
export default function BillingPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, applySession, refreshUser } = useAuth();
  const { publicConfig } = usePublicConfig();
  const { currency, setCurrency, detectedCountry } = useCurrencyDetection();
  const toast = useToast();
  const supportEmail = publicConfig.supportEmail || siteConfig.supportEmail;

  const initialPlanParam = (searchParams.get('plan') || '').toLowerCase();
  const initialCycleParam = searchParams.get('cycle');
  const initialStepParam = searchParams.get('step');

  const [step, setStep] = useState<Step>(() =>
    initialStepParam === 'checkout' && ['developer', 'team', 'pro'].includes(initialPlanParam)
      ? 'checkout'
      : 'select_plan'
  );
  const [isAnnual, setIsAnnual] = useState<boolean>(initialCycleParam !== 'monthly');
  const [billingMode, setBillingMode] = useState<'one_time' | 'recurring'>('one_time');
  const [selectedPlanId, setSelectedPlanId] = useState<string>(
    ['developer', 'team', 'pro', 'enterprise'].includes(initialPlanParam)
      ? initialPlanParam
      : 'team'
  );
  const [utrReference, setUtrReference] = useState('');
  const [verificationStatus, setVerificationStatus] = useState<'completed' | 'pending_approval'>(
    'completed'
  );
  const [isUpgrading, setIsUpgrading] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const [billingConfig, setBillingConfig] = useState<BillingConfigResponse | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadBillingConfig = useCallback(async () => {
    setLoadingConfig(true);
    setConfigError(null);
    try {
      const res = await api<BillingConfigResponse>('/billing/config');
      if (mountedRef.current) {
        setBillingConfig(res);
      }
    } catch (err: any) {
      if (mountedRef.current) {
        setConfigError(err?.message || 'Unable to load live payment gateway status.');
      }
    } finally {
      if (mountedRef.current) {
        setLoadingConfig(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    api<BillingConfigResponse>('/billing/config')
      .then((res) => {
        if (active) {
          setBillingConfig(res);
          setConfigError(null);
        }
      })
      .catch((err: any) => {
        if (active) {
          setConfigError(err?.message || 'Unable to load live payment gateway status.');
        }
      })
      .finally(() => {
        if (active) {
          setLoadingConfig(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const currentPlan = (user?.plan || 'free').toLowerCase();
  const currentRank = getPlanRank(currentPlan);

  const effectiveStep: Step =
    step === 'checkout' && !isAscendingUpgrade(currentPlan, selectedPlanId)
      ? 'select_plan'
      : step;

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
  const effectiveBillingMode: 'one_time' | 'recurring' = supportsRecurring
    ? billingMode
    : 'one_time';

  const checkoutCurrency: 'INR' | 'USD' = currency === 'INR' ? 'INR' : 'USD';
  const activeSelectedPlan =
    mergedPlans.find((p) => p.name.toLowerCase() === selectedPlanId.toLowerCase()) ||
    selectablePlans[1];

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
    if (!isAscendingUpgrade(currentPlan, planName)) return;
    const slug = planName.toLowerCase();
    setSelectedPlanId(slug);
    setCheckoutError(null);
    setStep('checkout');
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('plan', slug);
        next.set('step', 'checkout');
        return next;
      },
      { replace: true }
    );
  };

  const handleBackToPlans = () => {
    setCheckoutError(null);
    setStep('select_plan');
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('step');
        return next;
      },
      { replace: true }
    );
  };

  const handleConfirmUpgrade = async () => {
    setCheckoutError(null);
    if (!isAscendingUpgrade(currentPlan, selectedPlanId)) {
      const msg = 'Only upgrades to a higher subscription tier are permitted.';
      setCheckoutError(msg);
      toast.error(msg);
      return;
    }

    if (!paymentsEnabled) {
      const msg = `Online checkout is currently paused. Contact ${supportEmail} for tier activation.`;
      setCheckoutError(msg);
      toast.error(msg);
      return;
    }

    if (activeProvider === 'upi_qr' || activeProvider === 'manual') {
      const refId = utrReference.trim();
      if (!refId || refId.length < 4) {
        const msg =
          activeProvider === 'upi_qr'
            ? 'Please enter your 12-digit UPI UTR or payment reference number to verify.'
            : 'Please enter your transaction / invoice reference number to verify.';
        setCheckoutError(msg);
        toast.error(msg);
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
        const msg =
          orderRes?.message ||
          `Online checkout is currently managed by an administrator. Contact ${supportEmail}.`;
        setCheckoutError(msg);
        toast.error(msg);
        return;
      }

      const providerForOrder = orderRes.provider || activeProvider;

      // Provider 1: Razorpay Standard Checkout Modal (INR & USD, One-Time & Auto-Renew)
      if (providerForOrder === 'razorpay') {
        const keyId = orderRes.razorpayKeyId || billingConfig?.razorpayKeyId;
        if (!keyId || (!orderRes.razorpayOrderId && !orderRes.razorpaySubscriptionId)) {
          const msg = `Razorpay checkout is not configured on the server. Check /admin Live Controls or .env, or contact ${supportEmail}.`;
          setCheckoutError(msg);
          toast.error(msg);
          return;
        }

        const loaded = await loadRazorpayScript();
        const RazorpayCtor = (window as unknown as { Razorpay?: any }).Razorpay;
        if (!loaded || !RazorpayCtor) {
          const msg =
            'Unable to load Razorpay Checkout script. Please check your connection or blocker and try again.';
          setCheckoutError(msg);
          toast.error(msg);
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
              if (mountedRef.current) {
                setIsUpgrading(false);
                toast.info('Payment cancelled. No charge was made.');
              }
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
                  notes: `Razorpay checkout for ${selectedPlanId} (${checkoutCurrency} · ${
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
                const msg = verifyErr?.message || 'Razorpay payment verification failed.';
                setCheckoutError(msg);
                toast.error(msg);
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
            const msg = resp?.error?.description || 'Razorpay payment did not complete.';
            setCheckoutError(msg);
            toast.error(msg);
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
          const msg = 'Stripe Checkout URL could not be verified. Please contact support.';
          setCheckoutError(msg);
          toast.error(msg);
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
      const msg = err?.message || `Upgrade failed. Please contact ${supportEmail}.`;
      setCheckoutError(msg);
      toast.error(msg);
    } finally {
      if (!handoffToExternalModal && mountedRef.current) {
        setIsUpgrading(false);
      }
    }
  };

  const isRazorpayTestMode = Boolean(billingConfig?.razorpayKeyId?.startsWith('rzp_test_'));

  return (
    <div className="space-y-6 pb-10 animate-in fade-in duration-200">
      {/* Top Page Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#DCD8CB]">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (effectiveStep === 'checkout') {
                handleBackToPlans();
              } else {
                navigate('/app/settings');
              }
            }}
            className="mt-0.5 sm:mt-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCD8CB] bg-white hover:border-[#0D0D0C] text-xs font-mono font-bold text-[#0D0D0C] transition-colors cursor-pointer shrink-0 shadow-2xs"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{effectiveStep === 'checkout' ? 'All Plans' : 'Settings'}</span>
          </button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-[#0D0D0C] font-sans">
                {effectiveStep === 'select_plan' && 'Plans & Upgrades'}
                {effectiveStep === 'checkout' && 'Review & Complete Payment'}
                {effectiveStep === 'success' && 'Plan Upgrade Confirmed'}
              </h1>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#0D0D0C] text-[#C8F031] font-mono text-[10px] font-bold uppercase tracking-wider shrink-0">
                <Sparkles className="w-3 h-3" />
                <span>Current: {currentPlan}</span>
              </span>
            </div>
            <p className="text-xs font-mono text-[#6B675C] mt-1">
              {effectiveStep === 'select_plan' &&
                'Compare tier capacities, switch between INR & USD billing, and scale your agent guardrails.'}
              {effectiveStep === 'checkout' &&
                `Upgrading ${user?.email || 'your workspace'} to ${activeSelectedPlan.name} Tier.`}
              {effectiveStep === 'success' &&
                'Your subscription and resource quotas have been updated.'}
            </p>
          </div>
        </div>

        {/* Global Currency + Billing Cycle Bar (hidden on success screen) */}
        {effectiveStep !== 'success' && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {/* INR / USD Switcher */}
            <div
              className="inline-flex items-center gap-1 p-1 bg-white rounded-xl border border-[#DCD8CB] shadow-2xs"
              title={
                detectedCountry
                  ? `Auto-detected region: ${detectedCountry}. Switch between INR and USD anytime.`
                  : 'Select checkout currency (INR or USD)'
              }
            >
              <Globe className="w-3.5 h-3.5 text-[#6B675C] ml-1.5 mr-0.5 shrink-0" />
              <button
                type="button"
                onClick={() => setCurrency('INR')}
                className={`px-2.5 py-1.5 text-xs font-mono font-bold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                  checkoutCurrency === 'INR'
                    ? 'bg-[#0D0D0C] text-[#C8F031] shadow-2xs'
                    : 'text-[#6B675C] hover:text-[#0D0D0C]'
                }`}
              >
                INR (₹)
              </button>
              <button
                type="button"
                onClick={() => setCurrency('USD')}
                className={`px-2.5 py-1.5 text-xs font-mono font-bold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                  checkoutCurrency === 'USD'
                    ? 'bg-[#0D0D0C] text-[#C8F031] shadow-2xs'
                    : 'text-[#6B675C] hover:text-[#0D0D0C]'
                }`}
              >
                USD ($)
              </button>
            </div>

            {/* Monthly / Annual Cycle Switcher */}
            <div className="inline-flex items-center gap-1 p-1 bg-white rounded-xl border border-[#DCD8CB] shadow-2xs">
              <button
                type="button"
                onClick={() => setIsAnnual(false)}
                className={`px-3 py-1.5 text-xs font-mono font-semibold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  !isAnnual
                    ? 'bg-[#0D0D0C] text-[#F3F1EA] shadow-xs'
                    : 'text-[#6B675C] hover:text-[#0D0D0C]'
                }`}
              >
                <span>Monthly</span>
                {monthlyBadge && (
                  <span className="bg-[#C8F031] text-[#0D0D0C] text-[10px] font-mono font-black px-1.5 py-0.5 rounded">
                    {monthlyBadge}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setIsAnnual(true)}
                className={`px-3 py-1.5 text-xs font-mono font-semibold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  isAnnual
                    ? 'bg-[#0D0D0C] text-[#F3F1EA] shadow-xs'
                    : 'text-[#6B675C] hover:text-[#0D0D0C]'
                }`}
              >
                <span>Annual</span>
                {annualBadge && (
                  <span className="bg-[#C8F031] text-[#0D0D0C] text-[10px] font-mono font-black px-1.5 py-0.5 rounded">
                    Save {annualBadge.replace('-', '')}
                  </span>
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Config Load Error Banner (non-silent!) */}
      {configError && (
        <div className="p-4 rounded-xl border border-[#D8341B]/30 bg-[#FDE7E2]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 font-mono text-xs text-[#9E210F]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{configError}</span>
          </div>
          <button
            type="button"
            onClick={loadBillingConfig}
            className="px-3 py-1.5 rounded-lg bg-[#0D0D0C] text-[#C8F031] font-bold uppercase cursor-pointer self-start sm:self-auto shrink-0"
          >
            Retry Config
          </button>
        </div>
      )}

      {/* Region currency info note (e.g. EUR / GBP -> USD settlement) */}
      {currency !== checkoutCurrency && effectiveStep !== 'success' && (
        <div className="p-3 bg-[#FFF8E1] border border-[#A66E00]/30 text-[#7A5200] text-xs rounded-xl font-mono">
          Note: Regional display currency ({currency}) settles in{' '}
          <strong>{checkoutCurrency}</strong> at payment checkout. Switch to INR (₹) or USD ($)
          anytime above.
        </div>
      )}

      {/* STEP 1: Dedicated Plan Selection Screen */}
      {effectiveStep === 'select_plan' && (
        <div className="space-y-6">
          {/* Active Gateway & Discount Context Strip */}
          <div className="bg-white rounded-xl border border-[#DCD8CB] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono shadow-2xs">
            <div className="text-[#6B675C]">
              {annualBadge && monthlyBadge
                ? `Save ${annualBadge.replace('-', '')} on Annual & ${monthlyBadge.replace('-', '')} on Monthly plans.`
                : annualBadge
                ? `Annual commitment saves ${annualBadge.replace('-', '')} across eligible tiers.`
                : monthlyBadge
                ? `Monthly promotional discount (${monthlyBadge.replace('-', '')}) active.`
                : 'Flexible monthly and annual billing across all tiers.'}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {loadingConfig ? (
                <span className="text-[#6B675C]">Checking gateway status...</span>
              ) : paymentsEnabled ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#E3EFE7] text-[#1F5A3A] font-bold text-[11px]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>
                    Instant Checkout:{' '}
                    {activeProvider === 'razorpay'
                      ? isRazorpayTestMode
                        ? 'Razorpay (Test Mode)'
                        : 'Razorpay'
                      : activeProvider === 'stripe'
                      ? 'Stripe'
                      : activeProvider === 'upi_qr'
                      ? 'UPI QR'
                      : 'Manual'}
                  </span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF8E1] text-[#7A5200] font-bold text-[11px]">
                  <Mail className="w-3.5 h-3.5" />
                  <span>Assisted Activation Mode</span>
                </span>
              )}
            </div>
          </div>

          {/* 4-Column Tier Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 items-stretch pt-2">
            {selectablePlans.map((p) => {
              const planId = p.name.toLowerCase();
              const tierRank = getPlanRank(planId);
              const isCurrent = tierRank === currentRank;
              const isLowerTier = tierRank < currentRank;
              const isHigherTier = tierRank > currentRank;
              const pricing = p.pricing[checkoutCurrency] || p.pricing.USD;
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
                  item.id?.toLowerCase() === planId || item.name?.toLowerCase() === planId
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

              const formattedOriginalPrice = formatPlanCurrency(basePrice, checkoutCurrency);
              const formattedPrice = formatPlanCurrency(price, checkoutCurrency);
              const isPopular = Boolean(p.isPick && isHigherTier);

              return (
                <div
                  key={p.name}
                  className={`relative rounded-2xl p-6 flex flex-col justify-between transition-all duration-200 ${
                    isPopular
                      ? 'bg-[#0D0D0C] text-[#F3F1EA] border-2 border-[#C8F031] shadow-xl ring-4 ring-[#C8F031]/15'
                      : isCurrent
                      ? 'bg-white text-[#0D0D0C] border-2 border-[#0D0D0C] shadow-sm'
                      : isLowerTier
                      ? 'bg-[#FAF9F6] text-[#0D0D0C] border border-[#DCD8CB]/80 opacity-85'
                      : 'bg-white text-[#0D0D0C] border border-[#DCD8CB] hover:border-[#0D0D0C]/40 shadow-xs hover:shadow-lg'
                  }`}
                >
                  {isPopular && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 z-10">
                      <span className="inline-flex items-center gap-1.5 bg-[#C8F031] text-[#0D0D0C] text-[10px] font-mono font-black uppercase tracking-wider px-3.5 py-1 rounded-full shadow-md border border-[#0D0D0C]/10 whitespace-nowrap">
                        <Sparkles className="w-3 h-3 text-[#0D0D0C] shrink-0" />
                        <span>Recommended</span>
                      </span>
                    </div>
                  )}

                  <div className="space-y-4 flex-1 flex flex-col">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="font-sans font-extrabold text-xl tracking-tight truncate min-w-0">
                          {p.name}
                        </h2>
                        {isCurrent && (
                          <span className="text-[10px] font-mono uppercase bg-[#C8F031] text-[#0D0D0C] font-black px-2 py-0.5 rounded shadow-2xs whitespace-nowrap shrink-0">
                            Current
                          </span>
                        )}
                      </div>
                      <p
                        className={`text-xs font-sans mt-1 leading-snug min-h-[34px] flex items-center ${
                          isPopular ? 'text-[#A8A59A]' : 'text-[#6B675C]'
                        }`}
                      >
                        {meta.tagline}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-[#DCD8CB]/25">
                      {hasDiscount && (
                        <div className="flex items-center gap-2 mb-1 font-mono">
                          <span
                            className={`text-xs line-through ${
                              isPopular ? 'text-[#8E8B80]' : 'text-[#7A766B]'
                            }`}
                          >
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
                          <span
                            className={`text-xs font-mono font-medium whitespace-nowrap ${
                              isPopular ? 'text-[#A8A59A]' : 'text-[#6B675C]'
                            }`}
                          >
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

                    <div
                      className={`p-3 rounded-xl border text-xs font-mono space-y-2 ${
                        isPopular
                          ? 'bg-white/5 border-white/10'
                          : 'bg-[#F9F8F5] border-[#E8E5DC]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <div
                          className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${
                            isPopular
                              ? 'bg-white/10 text-[#C8F031]'
                              : 'bg-[#0D0D0C]/5 text-[#0D0D0C]'
                          }`}
                        >
                          <FolderGit2 className="w-3 h-3" />
                        </div>
                        <span
                          className={`font-semibold whitespace-nowrap ${
                            isPopular ? 'text-white' : 'text-[#0D0D0C]'
                          }`}
                        >
                          {meta.projects}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <div
                          className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${
                            isPopular
                              ? 'bg-white/10 text-[#C8F031]'
                              : 'bg-[#0D0D0C]/5 text-[#0D0D0C]'
                          }`}
                        >
                          <Layers className="w-3 h-3" />
                        </div>
                        <span
                          className={`font-semibold whitespace-nowrap ${
                            isPopular ? 'text-[#C8F031]' : 'text-[#1F5A3A]'
                          }`}
                        >
                          {meta.deps}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <div
                          className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${
                            isPopular
                              ? 'bg-white/10 text-[#C8F031]'
                              : 'bg-[#0D0D0C]/5 text-[#0D0D0C]'
                          }`}
                        >
                          <RefreshCw className="w-3 h-3" />
                        </div>
                        <span
                          className={`font-semibold whitespace-nowrap ${
                            isPopular ? 'text-white' : 'text-[#0D0D0C]'
                          }`}
                        >
                          {meta.scan}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-[#DCD8CB]/25 flex-1">
                      <span
                        className={`text-[10px] font-mono uppercase tracking-wider font-bold block ${
                          isPopular ? 'text-[#A8A59A]' : 'text-[#6B675C]'
                        }`}
                      >
                        Included Features:
                      </span>
                      <ul className="space-y-2">
                        {p.features.map((feat, fIdx) => (
                          <li key={fIdx} className="flex items-start gap-2 text-xs">
                            <div
                              className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                                isPopular
                                  ? 'bg-[#C8F031]/20 text-[#C8F031]'
                                  : 'bg-[#E3EFE7] text-[#1F5A3A]'
                              }`}
                            >
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            </div>
                            <span
                              className={`leading-snug ${
                                isPopular ? 'text-[#DCD8CB]' : 'text-[#5C594F]'
                              }`}
                            >
                              {feat.text}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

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
                            ? 'bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C] hover:shadow-md'
                            : 'bg-[#0D0D0C] hover:bg-[#262522] text-[#F3F1EA] hover:shadow-md'
                        }`}
                      >
                        <span>
                          {paymentsEnabled || loadingConfig
                            ? `Upgrade to ${p.name}`
                            : `Request ${p.name}`}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    ) : (
                      <a
                        href={`mailto:${supportEmail}?subject=Enterprise%20Tier%20Inquiry`}
                        className="w-full py-2.5 px-4 text-xs font-mono uppercase tracking-wider font-bold rounded-xl border border-[#0D0D0C] bg-white hover:bg-[#0D0D0C] hover:text-[#F3F1EA] text-[#0D0D0C] flex items-center justify-center gap-2 transition-all text-center cursor-pointer shadow-xs whitespace-nowrap"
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

      {/* STEP 2: Full-Screen Balanced Two-Column Payment Screen */}
      {effectiveStep === 'checkout' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* LEFT COLUMN (7 cols on lg): Order Summary & Renewal Options */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-[#DCD8CB] p-6 sm:p-7 flex flex-col justify-between gap-6 shadow-xs">
            <div className="space-y-5">
              {/* Top Tier & Price Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#DCD8CB]">
                <div className="space-y-1">
                  <span className="text-[11px] font-mono uppercase tracking-wider font-bold text-[#6B675C] block">
                    Order Summary
                  </span>
                  <h2 className="font-sans font-extrabold text-2xl text-[#0D0D0C]">
                    {activeSelectedPlan.name} Tier
                  </h2>
                  <p className="text-xs font-mono text-[#6B675C]">
                    {isAnnual
                      ? selectedHasDiscount
                        ? `Annual Billing (-${selectedDiscountPercent}% discount applied)`
                        : 'Annual Billing (12 months)'
                      : selectedHasDiscount
                      ? `Monthly Billing (-${selectedDiscountPercent}% discount applied)`
                      : 'Monthly Billing (1 month)'}
                  </p>
                </div>

                <div className="text-right font-mono">
                  {selectedHasDiscount && typeof selectedBasePerMonth === 'number' && (
                    <div className="text-xs line-through text-[#8E8B80]">
                      {formatPlanCurrency(selectedBasePerMonth, checkoutCurrency)}/mo
                    </div>
                  )}
                  <div className="font-black text-2xl text-[#0D0D0C] whitespace-nowrap">
                    {typeof selectedEffectivePerMonth === 'number'
                      ? `${formatPlanCurrency(selectedEffectivePerMonth, checkoutCurrency)}/mo`
                      : selectedEffectivePerMonth}
                  </div>
                </div>
              </div>

              {/* Renewal Mode Selector (when Razorpay/Stripe is active & payments enabled) */}
              {paymentsEnabled && supportsRecurring && (
                <div className="space-y-2.5">
                  <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#6B675C] block">
                    Choose Renewal Mode ({activeProvider === 'stripe' ? 'Stripe' : 'Razorpay'})
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setBillingMode('one_time')}
                      className={`p-3.5 rounded-xl border text-left font-mono transition-all cursor-pointer ${
                        effectiveBillingMode === 'one_time'
                          ? 'bg-[#0D0D0C] text-[#F3F1EA] border-[#0D0D0C] shadow-xs'
                          : 'bg-[#FAF9F5] text-[#0D0D0C] border-[#DCD8CB] hover:border-[#0D0D0C]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold">One-Time Pass</span>
                        {effectiveBillingMode === 'one_time' && (
                          <Check className="w-3.5 h-3.5 text-[#C8F031] shrink-0" />
                        )}
                      </div>
                      <p
                        className={`text-[11px] mt-1 ${
                          effectiveBillingMode === 'one_time' ? 'text-[#C9C6BA]' : 'text-[#6B675C]'
                        }`}
                      >
                        Single {isAnnual ? 'year' : 'month'} access, no auto-debit
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setBillingMode('recurring')}
                      className={`p-3.5 rounded-xl border text-left font-mono transition-all cursor-pointer ${
                        effectiveBillingMode === 'recurring'
                          ? 'bg-[#0D0D0C] text-[#C8F031] border-[#0D0D0C] shadow-xs'
                          : 'bg-[#FAF9F5] text-[#0D0D0C] border-[#DCD8CB] hover:border-[#0D0D0C]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold">Auto-Renew Subscription</span>
                        {effectiveBillingMode === 'recurring' && (
                          <Check className="w-3.5 h-3.5 text-[#C8F031] shrink-0" />
                        )}
                      </div>
                      <p
                        className={`text-[11px] mt-1 ${
                          effectiveBillingMode === 'recurring'
                            ? 'text-[#DCD8CB]'
                            : 'text-[#6B675C]'
                        }`}
                      >
                        Seamless renewal · cancel anytime in Settings
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {/* Grouped Pricing & Quotas Breakdown */}
              <div className="rounded-xl border border-[#DCD8CB] bg-[#F3F1EA]/60 p-4 space-y-2.5 text-xs font-mono">
                {selectedHasDiscount && (
                  <>
                    <div className="flex justify-between gap-3 text-[#6B675C]">
                      <span>Base Price ({isAnnual ? '12 months' : '1 month'})</span>
                      <span className="text-[#0D0D0C] font-semibold shrink-0">
                        {formatPlanCurrency(selectedBaseTotal, checkoutCurrency)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3 text-[#1F5A3A]">
                      <span>Applied Discount (-{selectedDiscountPercent}%)</span>
                      <span className="font-bold shrink-0">
                        -{formatPlanCurrency(selectedSavingsTotal, checkoutCurrency)}
                      </span>
                    </div>
                    <div className="border-t border-[#DCD8CB]/70 my-1" />
                  </>
                )}

                <div className="flex justify-between gap-3 text-[#6B675C]">
                  <span>Included Capacity</span>
                  <span className="font-bold text-[#0D0D0C] text-right">
                    {activeSelectedPlan.limits}
                  </span>
                </div>
                <div className="flex justify-between gap-3 text-[#6B675C]">
                  <span>Checkout Currency</span>
                  <span className="font-bold text-[#0D0D0C] text-right">
                    {checkoutCurrency === 'INR' ? 'INR (₹ · Indian Rupee)' : 'USD ($ · US Dollar)'}
                  </span>
                </div>
                <div className="flex justify-between gap-3 text-[#6B675C]">
                  <span>Activation</span>
                  <span className="font-bold text-[#1F5A3A] text-right">
                    {!paymentsEnabled
                      ? 'Assisted / Support Activation'
                      : activeProvider === 'razorpay' || activeProvider === 'stripe'
                      ? 'Instant upon gateway verification'
                      : 'Upon payment reference review'}
                  </span>
                </div>
                <div className="flex justify-between gap-3 text-[#6B675C]">
                  <span>Billing &amp; Support</span>
                  <span className="text-[#0D0D0C] text-right">
                    {effectiveBillingMode === 'recurring'
                      ? 'Cancel anytime from Workspace Settings'
                      : supportEmail}
                  </span>
                </div>
              </div>
            </div>

            {/* Bottom Highlighted Total Bar */}
            <div className="rounded-xl bg-[#0D0D0C] text-[#F3F1EA] p-4 sm:p-5 flex items-center justify-between gap-4 font-mono">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[#A8A59A] font-bold">
                  {paymentsEnabled
                    ? `Total Due Today (${checkoutCurrency})`
                    : `Estimated Plan Value (${checkoutCurrency})`}
                </div>
                <div className="text-[11px] text-[#C9C6BA] mt-0.5">
                  {isAnnual ? 'Full 12-month coverage' : 'Monthly billing period'}
                </div>
              </div>
              <div className="text-2xl sm:text-3xl font-black text-[#C8F031] whitespace-nowrap">
                {formatPlanCurrency(selectedFinalTotal, checkoutCurrency)}
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN (5 cols on lg): Equal-Height Payment Action Card */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-[#DCD8CB] p-6 sm:p-7 flex flex-col justify-between gap-5 shadow-xs">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#DCD8CB]">
                <h3 className="text-xs font-bold font-mono uppercase tracking-wider text-[#6B675C]">
                  Payment Details
                </h3>
                {paymentsEnabled && activeProvider === 'razorpay' && (
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase ${
                      isRazorpayTestMode
                        ? 'bg-[#FFF8E1] text-[#7A5200] border border-[#A66E00]/30'
                        : 'bg-[#E3EFE7] text-[#1F5A3A] border border-[#1F5A3A]/20'
                    }`}
                  >
                    {isRazorpayTestMode ? 'Test Mode' : 'Live Gateway'}
                  </span>
                )}
              </div>

              {loadingConfig ? (
                <div className="p-6 rounded-xl border border-[#DCD8CB] bg-[#F3F1EA]/60 text-center space-y-2 font-mono text-xs text-[#6B675C]">
                  <RefreshCw className="w-5 h-5 animate-spin mx-auto text-[#0D0D0C]" />
                  <p>Loading payment gateway configuration...</p>
                </div>
              ) : !paymentsEnabled ? (
                <div className="p-5 rounded-xl border border-[#DCD8CB] bg-[#F3F1EA]/70 space-y-4 font-mono text-xs">
                  <div className="flex items-center gap-2 font-bold text-[#0D0D0C]">
                    <Mail className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                    <span>Assisted Billing Active</span>
                  </div>
                  <p className="text-[#5C594F] leading-relaxed">
                    Direct online checkout is currently paused on this platform. Send an activation
                    request to our billing team or ask an admin to enable Checkout in Live Controls.
                  </p>
                  <div className="bg-white rounded-lg border border-[#DCD8CB] p-3 space-y-1 text-[11px]">
                    <div className="flex justify-between gap-2">
                      <span className="text-[#6B675C]">Workspace Account</span>
                      <span className="font-bold text-[#0D0D0C] truncate">
                        {user?.email || '—'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#6B675C]">Requested Plan</span>
                      <span className="font-bold text-[#0D0D0C]">
                        {activeSelectedPlan.name} ({isAnnual ? 'Annual' : 'Monthly'})
                      </span>
                    </div>
                  </div>
                </div>
              ) : activeProvider === 'razorpay' ? (
                <div className="space-y-4 font-mono">
                  <div className="p-4 rounded-xl border border-[#DCD8CB] bg-[#F3F1EA]/70 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#0D0D0C]">
                        <CreditCard className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                        <span>Razorpay Standard Checkout</span>
                      </div>
                      <span className="text-[11px] font-bold text-[#1F5A3A]">
                        {checkoutCurrency}
                      </span>
                    </div>

                    <p className="text-xs text-[#5C594F] leading-relaxed">
                      {effectiveBillingMode === 'recurring'
                        ? 'Authorize recurring Razorpay subscription billing with automatic renewal. You can cancel auto-renew anytime from Workspace Settings.'
                        : checkoutCurrency === 'INR'
                        ? 'Pay securely in INR via UPI / QR, Credit & Debit Cards, NetBanking, or Wallets.'
                        : 'Pay securely in USD using International Credit or Debit Cards via Razorpay.'}
                    </p>

                    {/* Supported Payment Methods Chips */}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(checkoutCurrency === 'INR'
                        ? ['UPI / QR', 'Cards', 'NetBanking', 'Wallets']
                        : ['Visa', 'Mastercard', 'Amex', 'International Cards']
                      ).map((method) => (
                        <span
                          key={method}
                          className="px-2 py-0.5 rounded-md bg-white border border-[#DCD8CB] text-[10px] font-bold text-[#0D0D0C]"
                        >
                          {method}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Billing Account Prefill Summary */}
                  <div className="p-3.5 rounded-xl border border-[#DCD8CB] bg-[#FAF9F5] space-y-1.5 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="text-[#6B675C]">Billing Email</span>
                      <span className="font-bold text-[#0D0D0C] truncate">
                        {user?.email || '—'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#6B675C]">Verification</span>
                      <span className="font-bold text-[#1F5A3A] flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>HMAC-SHA256 Signed</span>
                      </span>
                    </div>
                  </div>
                </div>
              ) : activeProvider === 'stripe' ? (
                <div className="p-4 rounded-xl border border-[#DCD8CB] bg-[#F3F1EA]/70 space-y-3 font-mono">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0D0D0C]">
                    <CreditCard className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                    <span>Stripe Hosted Checkout</span>
                  </div>
                  <p className="text-xs text-[#5C594F] leading-relaxed">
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
                <div className="p-4 rounded-xl border border-[#DCD8CB] bg-[#F3F1EA]/70 space-y-3 font-mono">
                  <div className="flex items-center gap-2 text-xs text-[#0D0D0C] font-bold">
                    <Zap className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                    <span>
                      {activeProvider === 'upi_qr'
                        ? 'UPI Payment & UTR Verification'
                        : 'Manual Invoice / Bank Transfer Verification'}
                    </span>
                  </div>
                  {activeProvider === 'upi_qr' && (
                    <div className="bg-white p-3 rounded-lg border border-[#DCD8CB] space-y-1.5 text-xs">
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
                    <label
                      htmlFor="upgrade-utr-input"
                      className="text-[11px] font-mono text-[#0D0D0C] font-bold block mb-1"
                    >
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
                </div>
              )}

              {/* Inline Checkout Error + Quick INR Switch Helper for USD */}
              {checkoutError && (
                <div className="p-3 rounded-xl border border-[#D8341B]/30 bg-[#FDE7E2] text-[#9E210F] text-xs font-mono space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{checkoutError}</span>
                  </div>
                  {checkoutCurrency === 'USD' && activeProvider === 'razorpay' && (
                    <button
                      type="button"
                      onClick={() => {
                        setCurrency('INR');
                        setCheckoutError(null);
                      }}
                      className="text-[11px] font-bold underline cursor-pointer text-[#0D0D0C]"
                    >
                      Switch to INR (₹) checkout →
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Pinned Actions + Legal Trust Note */}
            <div className="space-y-3 pt-4 border-t border-[#DCD8CB]">
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-3">
                <Button
                  variant="outline"
                  onClick={handleBackToPlans}
                  disabled={isUpgrading}
                  className="text-xs py-3 px-4 font-mono flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                  <span>Back</span>
                </Button>

                {paymentsEnabled ? (
                  <Button
                    variant="primary"
                    onClick={handleConfirmUpgrade}
                    disabled={isUpgrading || loadingConfig}
                    className="flex-1 text-xs py-3 px-4 font-mono uppercase tracking-wider font-bold flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    {isUpgrading ? (
                      <>
                        <div className="w-3.5 h-3.5 border-2 border-[#0D0D0C] border-t-transparent rounded-full animate-spin shrink-0" />
                        <span>
                          {activeProvider === 'stripe'
                            ? 'Redirecting to Stripe...'
                            : activeProvider === 'razorpay'
                            ? 'Opening Razorpay...'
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
                ) : (
                  <a
                    href={`mailto:${supportEmail}?subject=${encodeURIComponent(
                      `${siteConfig.name} ${activeSelectedPlan.name} Tier Upgrade (${user?.email || ''})`
                    )}`}
                    className="flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#0D0D0C] text-[#C8F031] font-mono text-xs font-bold uppercase tracking-wider hover:bg-[#262522] transition-colors whitespace-nowrap"
                  >
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    <span>Email {supportEmail}</span>
                  </a>
                )}
              </div>

              <p className="text-[11px] font-mono text-[#6B675C] text-center">
                Covered by our{' '}
                <Link to="/terms" className="underline hover:text-[#0D0D0C]">
                  Terms
                </Link>{' '}
                &amp;{' '}
                <Link to="/refund-policy" className="underline hover:text-[#0D0D0C]">
                  Refund Policy
                </Link>
                .
              </p>
            </div>
          </div>
        </div>
      )}

      {/* STEP 3: Confirmation Screen */}
      {effectiveStep === 'success' && (
        <div className="bg-white rounded-2xl border border-[#DCD8CB] p-8 sm:p-12 text-center space-y-6 shadow-xs max-w-2xl mx-auto">
          <div className="w-16 h-16 bg-[#C8F031] text-[#0D0D0C] rounded-2xl flex items-center justify-center mx-auto shadow-md">
            <Sparkles className="w-8 h-8" />
          </div>

          <div className="space-y-2 max-w-md mx-auto">
            <h2 className="text-2xl font-extrabold font-sans text-[#0D0D0C]">
              {verificationStatus === 'completed'
                ? `Welcome to ${activeSelectedPlan.name} Tier!`
                : `${activeSelectedPlan.name} Upgrade Submitted!`}
            </h2>
            <p className="text-xs text-[#6B675C] font-mono leading-relaxed">
              {verificationStatus === 'completed'
                ? 'Your workspace subscription has been upgraded and your new quota limits are active immediately:'
                : 'Payment details received. Your plan will activate once verified:'}
            </p>
          </div>

          <div className="inline-flex items-center gap-3 bg-[#F3F1EA] border border-[#DCD8CB] rounded-xl px-5 py-3 font-mono text-xs text-[#0D0D0C]">
            <ShieldCheck className="w-4 h-4 text-[#1F5A3A] shrink-0" />
            <span className="font-semibold">{activeSelectedPlan.limits}</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button
              variant="outline"
              onClick={() => navigate('/app')}
              className="py-2.5 px-5 font-mono text-xs uppercase tracking-wider font-bold whitespace-nowrap"
            >
              Go to Overview
            </Button>
            <Button
              variant="primary"
              onClick={() => navigate('/app/settings')}
              className="py-2.5 px-5 font-mono text-xs uppercase tracking-wider font-bold whitespace-nowrap"
            >
              View Workspace Settings
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
