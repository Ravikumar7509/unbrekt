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
  ShieldCheck,
  ArrowRight,
  Check,
  FolderGit2,
  Layers,
  RefreshCw,
  ExternalLink,
  Mail,
  AlertTriangle,
  CalendarClock,
  Lock
} from 'lucide-react';
import { Button } from '../shared/ui/Button';
import { HeadingBackButton } from '../shared/ui/HeadingBackButton';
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

interface BillingTrialConfig {
  enabled: boolean;
  days: number;
  eligiblePlans: Array<'developer' | 'team' | 'pro'>;
  hasUsedTrial?: boolean;
  eligibleForUser?: boolean | null;
}

interface BillingConfigResponse {
  paymentsEnabled: boolean;
  provider: 'upi_qr' | 'razorpay' | 'stripe' | 'manual' | string;
  detectedCountry?: string | null;
  recommendedCurrency?: 'INR' | 'USD' | null;
  trial?: BillingTrialConfig;
  upi?: { vpa: string; payeeName: string; configured?: boolean };
  razorpayKeyId?: string | null;
  stripePublishableKey?: string | null;
  plans?: BillingPlanConfig[];
}

function formatScanCadence(minutes?: number): string {
  if (!minutes || !Number.isFinite(minutes)) return 'Continuous scans';
  if (minutes >= 1440 && minutes % 1440 === 0) return 'Daily scans';
  if (minutes >= 60 && minutes % 60 === 0) {
    const hrs = minutes / 60;
    return hrs === 1 ? 'Hourly scans' : `Every ${hrs}h scans`;
  }
  return `Every ${minutes} min`;
}

function formatFutureDate(daysFromNow: number): string {
  const target = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000);
  return target.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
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
    tagline: 'For solo builders shipping production AI workflows',
    projects: '5 Projects',
    deps: '20 Dependencies',
    scan: 'Hourly scans'
  },
  team: {
    tagline: 'For growing engineering teams monitoring shared fleets',
    projects: '20 Projects',
    deps: '100 Dependencies',
    scan: 'Every 15 min'
  },
  pro: {
    tagline: 'For high-frequency, mission-critical agent pipelines',
    projects: '100 Projects',
    deps: '500 Dependencies',
    scan: 'Every 5 min'
  },
  enterprise: {
    tagline: 'Custom governance, dedicated SLA & private deployment',
    projects: 'Custom Projects',
    deps: 'Custom Dependencies',
    scan: 'Custom cadence'
  }
};

type Step = 'select_plan' | 'checkout' | 'success';
type CheckoutOption = 'trial' | 'recurring' | 'one_time';

/** High-craft Plans & Checkout experience with silent IP currency localization. */
export default function BillingPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, applySession, refreshUser } = useAuth();
  const { publicConfig } = usePublicConfig();
  const { currency: checkoutCurrency } = useCurrencyDetection();
  const toast = useToast();
  const supportEmail = publicConfig.supportEmail || siteConfig.supportEmail;

  const initialPlanParam = (searchParams.get('plan') || '').toLowerCase();
  const initialCycleParam = searchParams.get('cycle');
  const initialStepParam = searchParams.get('step');
  const initialTrialParam = searchParams.get('trial') === '1';

  const [step, setStep] = useState<Step>(() =>
    initialStepParam === 'checkout' && ['developer', 'team', 'pro'].includes(initialPlanParam)
      ? 'checkout'
      : 'select_plan'
  );
  const [isAnnual, setIsAnnual] = useState<boolean>(initialCycleParam === 'annual');
  const [checkoutOption, setCheckoutOption] = useState<CheckoutOption>(
    initialTrialParam ? 'trial' : 'recurring'
  );
  const [selectedPlanId, setSelectedPlanId] = useState<string>(
    ['developer', 'team', 'pro', 'enterprise'].includes(initialPlanParam)
      ? initialPlanParam
      : 'team'
  );
  const [utrReference, setUtrReference] = useState('');
  const [verificationStatus, setVerificationStatus] = useState<'completed' | 'pending_approval'>(
    'completed'
  );
  const [completedIsTrial, setCompletedIsTrial] = useState(false);
  const [completedTrialEndsAt, setCompletedTrialEndsAt] = useState<string | null>(null);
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

  // Re-sync plan, billing cycle, step & trial options whenever URL search params change while BillingPage stays mounted
  const searchKey = searchParams.toString();
  const [prevSearchKey, setPrevSearchKey] = useState(searchKey);
  if (prevSearchKey !== searchKey) {
    setPrevSearchKey(searchKey);
    const hasStripeReturn = Boolean(
      searchParams.get('stripe_session_id') && searchParams.get('order_id')
    );
    if (!hasStripeReturn && searchParams.get('payment_cancelled') !== '1') {
      const planParam = (searchParams.get('plan') || '').toLowerCase();
        const cycleParam = searchParams.get('cycle');
        const stepParam = searchParams.get('step');
        const trialParam = searchParams.get('trial');

        if (planParam && ['developer', 'team', 'pro', 'enterprise'].includes(planParam)) {
          setSelectedPlanId(planParam);
        }
        if (cycleParam === 'annual' || cycleParam === 'monthly') {
          setIsAnnual(cycleParam === 'annual');
        }
        if (trialParam === '1') {
          setCheckoutOption('trial');
        } else if (trialParam === '0') {
          setCheckoutOption('recurring');
        }
        if (stepParam === 'checkout' && ['developer', 'team', 'pro'].includes(planParam)) {
          setStep('checkout');
          setCheckoutError(null);
        } else if (stepParam === 'select_plan') {
          setStep('select_plan');
        }
    }
  }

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
        setConfigError(err?.message || 'Unable to reach billing server right now.');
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
          setConfigError(err?.message || 'Unable to reach billing server right now.');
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

  // Verify Stripe Checkout return directly on /app/billing
  useEffect(() => {
    const stripeSessionId = searchParams.get('stripe_session_id');
    const orderId = searchParams.get('order_id');
    const paymentCancelled = searchParams.get('payment_cancelled');

    if (paymentCancelled === '1') {
      setSearchParams({}, { replace: true });
      return;
    }

    if (!stripeSessionId || !orderId) return;

    let cancelled = false;
    toast.info('Confirming your checkout session...');

    api<{
      success: boolean;
      status: 'completed' | 'pending_approval';
      csrfToken?: string;
      user?: any;
      message?: string;
    }>('/billing/verify', {
      method: 'POST',
      body: {
        orderId,
        paymentId: stripeSessionId,
        notes: 'Stripe Checkout session verification'
      }
    })
      .then(async (res) => {
        if (cancelled) return;
        setVerificationStatus(res.status || 'completed');
        const subStatus = res.user?.subscription?.status;
        setCompletedIsTrial(subStatus === 'trialing');
        setCompletedTrialEndsAt(res.user?.subscription?.trialEndsAt || null);
        if (res.csrfToken || res.user) {
          applySession({ user: res.user, csrfToken: res.csrfToken });
        } else {
          await refreshUser().catch(() => {});
        }
        triggerSync();
        setStep('success');
        toast.success(res.message || 'Your subscription is active.');
      })
      .catch((err: any) => {
        if (cancelled) return;
        const msg = err?.message || 'Could not confirm Stripe checkout session.';
        setCheckoutError(msg);
        toast.error(msg);
      })
      .finally(() => {
        if (!cancelled) {
          setSearchParams({}, { replace: true });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [searchParams, setSearchParams, applySession, refreshUser, toast]);

  const currentPlan = (user?.plan || 'free').toLowerCase();
  const currentRank = getPlanRank(currentPlan);

  const effectiveStep: Step =
    step === 'checkout' && !isAscendingUpgrade(currentPlan, selectedPlanId)
      ? 'select_plan'
      : step;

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

  const activeProvider = billingConfig?.provider || 'razorpay';
  const paymentsEnabled = billingConfig?.paymentsEnabled ?? false;
  const supportsRecurring = activeProvider === 'stripe' || activeProvider === 'razorpay';

  // Free Trial eligibility
  const trialConfig = billingConfig?.trial;
  const trialDays = Math.min(30, Math.max(1, trialConfig?.days || 7));
  const trialEligiblePlans = trialConfig?.eligiblePlans || ['developer', 'team', 'pro'];
  const userHasUsedTrial = Boolean(user?.hasUsedTrial || trialConfig?.hasUsedTrial);
  const canUserClaimTrialGlobally =
    Boolean(paymentsEnabled) &&
    Boolean(trialConfig?.enabled) &&
    supportsRecurring &&
    currentPlan === 'free' &&
    !userHasUsedTrial;

  const isPlanTrialEligible = (planSlug: string): boolean =>
    canUserClaimTrialGlobally &&
    trialEligiblePlans.includes(planSlug.toLowerCase() as 'developer' | 'team' | 'pro');

  const selectedPlanSlug = selectedPlanId.toLowerCase();
  const canStartTrialForSelectedPlan = isPlanTrialEligible(selectedPlanSlug);

  const resolvedCheckoutOption: CheckoutOption = (() => {
    if (!supportsRecurring) return 'one_time';
    if (checkoutOption === 'trial' && canStartTrialForSelectedPlan) return 'trial';
    if (checkoutOption === 'trial' && !canStartTrialForSelectedPlan) return 'recurring';
    return checkoutOption;
  })();

  const isStartingTrial = resolvedCheckoutOption === 'trial';
  const effectiveBillingMode: 'one_time' | 'recurring' =
    resolvedCheckoutOption === 'one_time' ? 'one_time' : 'recurring';

  const activeSelectedPlan =
    mergedPlans.find((p) => p.name.toLowerCase() === selectedPlanSlug) || selectablePlans[1];

  const liveSelectedDp = billingConfig?.plans?.find(
    (item) =>
      item.id?.toLowerCase() === selectedPlanSlug || item.name?.toLowerCase() === selectedPlanSlug
  );
  const selectedMetaFallback = PLAN_META[selectedPlanSlug] || PLAN_META.developer;
  const selectedMeta = {
    projects:
      selectedPlanSlug !== 'enterprise' && typeof liveSelectedDp?.maxProjects === 'number'
        ? `${liveSelectedDp.maxProjects} Projects`
        : selectedMetaFallback.projects,
    deps:
      selectedPlanSlug !== 'enterprise' && typeof liveSelectedDp?.maxDependencies === 'number'
        ? `${liveSelectedDp.maxDependencies} Dependencies`
        : selectedMetaFallback.deps,
    scan:
      typeof liveSelectedDp?.scanIntervalMinutes === 'number'
        ? formatScanCadence(liveSelectedDp.scanIntervalMinutes)
        : selectedMetaFallback.scan
  };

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
  const dueTodayTotal = isStartingTrial ? 0 : selectedFinalTotal;
  const trialEndLabel = formatFutureDate(trialDays);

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

  const handleSelectPlan = (planName: string, preferTrial = false) => {
    if (!isAscendingUpgrade(currentPlan, planName)) return;
    const slug = planName.toLowerCase();
    const useTrial = Boolean(preferTrial && isPlanTrialEligible(slug));
    setSelectedPlanId(slug);
    setCheckoutError(null);
    if (useTrial) {
      setCheckoutOption('trial');
    } else if (supportsRecurring) {
      setCheckoutOption('recurring');
    } else {
      setCheckoutOption('one_time');
    }
    setStep('checkout');
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('plan', slug);
        next.set('step', 'checkout');
        next.set('trial', useTrial ? '1' : '0');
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
        next.delete('trial');
        return next;
      },
      { replace: true }
    );
  };

  const handleCheckoutModeChange = (nextMode: CheckoutOption) => {
    setCheckoutOption(nextMode);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('trial', nextMode === 'trial' ? '1' : '0');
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
            ? 'Enter your 12-digit UPI UTR or payment reference number to submit.'
            : 'Enter your transfer or invoice reference number to submit.';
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
        isTrial?: boolean;
        trialDays?: number;
        amount?: number;
        recurringAmount?: number;
        currency?: string;
        provider?: string;
        message?: string;
      }>('/billing/create-order', {
        method: 'POST',
        body: {
          plan: selectedPlanSlug,
          billingCycle: isAnnual ? 'annual' : 'monthly',
          currency: checkoutCurrency,
          billingMode: effectiveBillingMode,
          startTrial: isStartingTrial
        }
      });

      if (!orderRes?.enabled || !orderRes.orderId) {
        const msg =
          orderRes?.message ||
          `Online checkout is currently assisted by our team. Email ${supportEmail} to activate.`;
        setCheckoutError(msg);
        toast.error(msg);
        return;
      }

      const providerForOrder = orderRes.provider || activeProvider;

      if (providerForOrder === 'razorpay') {
        const keyId = orderRes.razorpayKeyId || billingConfig?.razorpayKeyId;
        if (!keyId || (!orderRes.razorpayOrderId && !orderRes.razorpaySubscriptionId)) {
          const msg =
            'Razorpay returned an incomplete session. Verify Razorpay API keys on the server or try again.';
          setCheckoutError(msg);
          toast.error(msg);
          return;
        }

        const loaded = await loadRazorpayScript();
        const RazorpayCtor = (window as unknown as { Razorpay?: any }).Razorpay;
        if (!loaded || !RazorpayCtor) {
          const msg =
            'Could not load Razorpay checkout (checkout.razorpay.com may be blocked by a network filter or ad-blocker).';
          setCheckoutError(msg);
          toast.error(msg);
          return;
        }

        handoffToExternalModal = true;
        const rzpOptions: Record<string, any> = {
          key: keyId,
          name: siteConfig.name,
          description: isStartingTrial
            ? `${activeSelectedPlan.name} · ${trialDays}-day free trial`
            : `${activeSelectedPlan.name} (${isAnnual ? 'Annual' : 'Monthly'}${
                orderRes.razorpaySubscriptionId ? ' · Auto-renew' : ''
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
                message?: string;
              }>('/billing/verify', {
                method: 'POST',
                body: {
                  orderId: orderRes.orderId,
                  paymentId: response.razorpay_payment_id,
                  signature: response.razorpay_signature,
                  notes: `Razorpay checkout for ${selectedPlanSlug} (${checkoutCurrency})`
                }
              });

              if (!mountedRef.current) return;
              setVerificationStatus(verifyRes.status || 'completed');
              const subStatus = verifyRes.user?.subscription?.status;
              setCompletedIsTrial(isStartingTrial || subStatus === 'trialing');
              setCompletedTrialEndsAt(verifyRes.user?.subscription?.trialEndsAt || null);
              if (verifyRes.csrfToken || verifyRes.user) {
                applySession({ user: verifyRes.user, csrfToken: verifyRes.csrfToken });
              } else {
                await refreshUser().catch(() => {});
              }
              triggerSync();
              setStep('success');
            } catch (verifyErr: any) {
              if (mountedRef.current) {
                const msg =
                  verifyErr?.message ||
                  'Payment succeeded with Razorpay but server verification failed. Do not pay twice — contact support with your payment ID.';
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
            const desc = resp?.error?.description;
            const reason = resp?.error?.reason ? ` (${resp.error.reason})` : '';
            const msg = desc ? `${desc}${reason}` : 'Payment did not complete at Razorpay.';
            setCheckoutError(msg);
            toast.error(msg);
            setIsUpgrading(false);
          }
        });

        rzp.open();
        return;
      }

      if (providerForOrder === 'stripe') {
        const stripeUrl = orderRes.stripeCheckoutUrl;
        let isValidStripeHttpsUrl = false;
        if (stripeUrl) {
          try {
            const parsed = new URL(stripeUrl);
            isValidStripeHttpsUrl =
              parsed.protocol === 'https:' &&
              (parsed.hostname === 'checkout.stripe.com' || parsed.hostname.endsWith('.stripe.com'));
          } catch {
            isValidStripeHttpsUrl = false;
          }
        }
        if (!isValidStripeHttpsUrl || !stripeUrl) {
          const msg = 'Stripe returned an invalid checkout URL. Please try again or contact support.';
          setCheckoutError(msg);
          toast.error(msg);
          return;
        }
        window.location.assign(stripeUrl);
        return;
      }

      const refId = utrReference.trim();
      const verifyRes = await api<{
        success: boolean;
        status: 'completed' | 'pending_approval';
        csrfToken?: string;
        user?: any;
      }>('/billing/verify', {
        method: 'POST',
        body: {
          orderId: orderRes.orderId,
          paymentId: refId,
          notes: `Upgrade request to ${selectedPlanSlug}`
        }
      });

      setVerificationStatus(verifyRes.status || 'pending_approval');
      setCompletedIsTrial(false);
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
      const msg = err?.message || `Checkout failed. Please try again or email ${supportEmail}.`;
      setCheckoutError(msg);
      toast.error(msg);
    } finally {
      if (!handoffToExternalModal && mountedRef.current) {
        setIsUpgrading(false);
      }
    }
  };

  const providerFriendlyName =
    activeProvider === 'razorpay'
      ? 'Razorpay'
      : activeProvider === 'stripe'
      ? 'Stripe'
      : activeProvider === 'upi_qr'
      ? 'UPI'
      : 'Bank Transfer';

  const primaryCtaLabel = isUpgrading
    ? activeProvider === 'stripe'
      ? 'Redirecting to Stripe...'
      : activeProvider === 'razorpay'
      ? 'Opening secure checkout...'
      : 'Submitting...'
    : isStartingTrial
    ? `Start ${trialDays}-day free trial`
    : activeProvider === 'razorpay' || activeProvider === 'stripe'
    ? `Pay ${formatPlanCurrency(dueTodayTotal, checkoutCurrency)}`
    : 'Submit payment reference';

  return (
    <div
      className={`space-y-6 pb-16 animate-in fade-in duration-200 ${
        effectiveStep === 'checkout' ? 'max-w-[580px] mx-auto pt-2' : ''
      }`}
    >
      {/* Clean Single-Row Page Header (Plans & Confirmation Steps) */}
      {effectiveStep !== 'checkout' && (
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E2DFD3]">
          <div className="space-y-2.5 min-w-0">
            {effectiveStep === 'success' ? (
              <HeadingBackButton fallback="/app" label="Back to overview" />
            ) : (
              <HeadingBackButton fallback="/app/settings" label="Back to settings" />
            )}

            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl lg:text-[28px] font-extrabold tracking-tight text-[#0D0D0C] font-sans leading-tight truncate">
                {effectiveStep === 'select_plan' && 'Plans & Pricing'}
                {effectiveStep === 'success' &&
                  (verificationStatus === 'completed'
                    ? completedIsTrial
                      ? 'Your free trial is active'
                      : `Welcome to ${activeSelectedPlan.name}`
                    : 'Payment submitted')}
              </h1>
              {effectiveStep === 'select_plan' && (
                <p className="text-xs sm:text-sm text-[#6B675C] mt-0.5">
                  {canUserClaimTrialGlobally
                    ? `Start any paid plan free for ${trialDays} days, or choose monthly or annual billing.`
                    : 'Scale project capacity, dependency limits, and monitoring frequency.'}
                </p>
              )}
            </div>
          </div>

          {/* Cadence Segmented Switch (Monthly / Annual) — Zero Currency Toggle */}
          {effectiveStep !== 'success' && (
            <div className="inline-flex items-center p-1 bg-[#EAE7DC]/80 rounded-xl border border-[#DFDBD0] self-start sm:self-auto shrink-0">
              <button
                type="button"
                onClick={() => setIsAnnual(false)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  !isAnnual
                    ? 'bg-white text-[#0D0D0C] shadow-xs'
                    : 'text-[#6B675C] hover:text-[#0D0D0C]'
                }`}
              >
                <span>Monthly</span>
                {monthlyBadge && (
                  <span className="bg-[#C8F031] text-[#0D0D0C] text-[10px] font-bold px-1.5 py-0.5 rounded">
                    {monthlyBadge}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setIsAnnual(true)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  isAnnual
                    ? 'bg-white text-[#0D0D0C] shadow-xs'
                    : 'text-[#6B675C] hover:text-[#0D0D0C]'
                }`}
              >
                <span>Annual</span>
                {annualBadge && (
                  <span className="bg-[#C8F031] text-[#0D0D0C] text-[10px] font-bold px-1.5 py-0.5 rounded">
                    Save {annualBadge.replace('-', '')}
                  </span>
                )}
              </button>
            </div>
          )}
        </header>
      )}

      {/* Config Error Alert */}
      {configError && (
        <div className="p-4 rounded-2xl border border-[#D8341B]/25 bg-[#FDE7E2]/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-[#9E210F]">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{configError}</span>
          </div>
          <button
            type="button"
            onClick={loadBillingConfig}
            className="px-3.5 py-1.5 rounded-lg bg-[#0D0D0C] text-[#C8F031] text-xs font-semibold cursor-pointer self-start sm:self-auto shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Active Trial Status Strip */}
      {user?.subscription?.status === 'trialing' && effectiveStep === 'select_plan' && (
        <div className="rounded-2xl border border-[#1F5A3A]/20 bg-[#E3EFE7]/75 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 text-sm text-[#1F5A3A]">
            <CalendarClock className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
            <span>
              Your <strong className="capitalize">{currentPlan}</strong> free trial is active
              {user.subscription.trialEndsAt || user.subscription.currentPeriodEnd
                ? ` through ${new Date(
                    user.subscription.trialEndsAt || user.subscription.currentPeriodEnd || ''
                  ).toLocaleDateString()}`
                : ''}
              .
            </span>
          </div>
          <Link
            to="/app/settings"
            className="text-xs font-semibold text-[#1F5A3A] underline underline-offset-2 shrink-0"
          >
            Manage subscription
          </Link>
        </div>
      )}

      {/* VIEW 1: Clean Plan Comparison Grid */}
      {effectiveStep === 'select_plan' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 items-stretch pt-1">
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
              ? clampDiscountPercent(isAnnual ? p.annualDiscountPercent : p.monthlyDiscountPercent)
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
              tagline: 'Custom setup for larger organizations',
              projects: 'Custom Projects',
              deps: 'Custom Dependencies',
              scan: 'Custom cadence'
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
            const cardHasTrial = isHigherTier && isPlanTrialEligible(planId);

            return (
              <div
                key={p.name}
                className={`relative rounded-2xl p-6 flex flex-col justify-between transition-all duration-200 ${
                  isPopular
                    ? 'bg-[#0D0D0C] text-[#F3F1EA] ring-2 ring-[#C8F031] shadow-[0_18px_40px_-20px_rgba(13,13,12,0.5)]'
                    : isCurrent
                    ? 'bg-white text-[#0D0D0C] border-2 border-[#0D0D0C] shadow-xs'
                    : isLowerTier
                    ? 'bg-[#FAF9F6] text-[#0D0D0C] border border-[#E2DFD3] opacity-80'
                    : 'bg-white text-[#0D0D0C] border border-[#E2DFD3] hover:border-[#0D0D0C]/45 shadow-2xs hover:shadow-md'
                }`}
              >
                {isPopular && (
                  <div className="absolute -top-3 left-6">
                    <span className="inline-flex items-center bg-[#C8F031] text-[#0D0D0C] text-[10px] uppercase tracking-wider font-extrabold px-2.5 py-0.5 rounded-full shadow-xs">
                      Recommended
                    </span>
                  </div>
                )}

                <div className="space-y-4 flex-1 flex flex-col">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-sans font-extrabold text-xl tracking-tight">
                        {p.name}
                      </h2>
                      {isCurrent && (
                        <span className="text-[11px] font-semibold bg-[#C8F031] text-[#0D0D0C] px-2.5 py-0.5 rounded-full">
                          Current
                        </span>
                      )}
                    </div>
                    <p
                      className={`text-xs mt-1.5 leading-relaxed min-h-[34px] ${
                        isPopular ? 'text-[#B5B2A8]' : 'text-[#6B675C]'
                      }`}
                    >
                      {meta.tagline}
                    </p>
                  </div>

                  <div
                    className={`pt-3.5 border-t ${
                      isPopular ? 'border-white/10' : 'border-[#ECE9DF]'
                    }`}
                  >
                    {hasDiscount && (
                      <div className="flex items-center gap-2 mb-1">
                        <span
                          className={`text-xs line-through font-sans tabular-nums ${
                            isPopular ? 'text-[#8E8B80]' : 'text-[#7A766B]'
                          }`}
                        >
                          {formattedOriginalPrice}
                        </span>
                        <span className="bg-[#C8F031] text-[#0D0D0C] text-[10px] font-bold px-1.5 py-0.5 rounded">
                          {activeDiscount}% off
                        </span>
                      </div>
                    )}
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-sans text-3xl xl:text-[34px] font-extrabold tracking-tight tabular-nums leading-none">
                        {formattedPrice}
                      </span>
                      {typeof price === 'number' && (
                        <span
                          className={`text-xs font-medium ${
                            isPopular ? 'text-[#A8A59A]' : 'text-[#6B675C]'
                          }`}
                        >
                          / month
                        </span>
                      )}
                    </div>
                    <div
                      className={`text-xs mt-1.5 font-sans tabular-nums ${
                        isPopular ? 'text-[#A8A59A]' : 'text-[#6B675C]'
                      }`}
                    >
                      {typeof price === 'number'
                        ? cardHasTrial
                          ? `${formatPlanCurrency(0, checkoutCurrency)} today · ${trialDays}-day free trial`
                          : isAnnual
                          ? 'Billed annually'
                          : 'Billed monthly'
                        : 'Tailored SLA & volume pricing'}
                    </div>
                  </div>

                  <div
                    className={`p-3.5 rounded-xl text-xs space-y-2 ${
                      isPopular
                        ? 'bg-white/[0.06] border border-white/10'
                        : 'bg-[#FAF9F5] border border-[#ECE9DF]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <FolderGit2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isPopular ? 'text-[#C8F031]' : 'text-[#0D0D0C]'
                        }`}
                      />
                      <span className="font-medium">{meta.projects}</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <Layers
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isPopular ? 'text-[#C8F031]' : 'text-[#1F5A3A]'
                        }`}
                      />
                      <span className="font-medium">{meta.deps}</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <RefreshCw
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isPopular ? 'text-[#C8F031]' : 'text-[#0D0D0C]'
                        }`}
                      />
                      <span className="font-medium">{meta.scan}</span>
                    </div>
                  </div>

                  <ul className="space-y-2 pt-1 flex-1">
                    {p.features.map((feat, fIdx) => (
                      <li key={fIdx} className="flex items-start gap-2 text-xs">
                        <div
                          className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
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

                <div
                  className={`pt-5 mt-5 border-t space-y-2 ${
                    isPopular ? 'border-white/10' : 'border-[#ECE9DF]'
                  }`}
                >
                  {isCurrent ? (
                    <button
                      type="button"
                      disabled
                      className="w-full py-2.5 px-4 text-xs font-semibold rounded-xl cursor-not-allowed text-center bg-[#F3F1EA] text-[#6B675C] border border-[#DCD8CB]"
                    >
                      Current plan
                    </button>
                  ) : isLowerTier ? (
                    <div className="w-full py-2.5 px-4 text-xs font-medium rounded-xl border border-[#DCD8CB] bg-[#F3F1EA]/70 text-[#8E8B80] text-center">
                      Included in your plan
                    </div>
                  ) : typeof price === 'number' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleSelectPlan(p.name, cardHasTrial)}
                        className={`w-full py-2.5 px-4 text-xs font-bold rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-all ${
                          isPopular
                            ? 'bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C]'
                            : 'bg-[#0D0D0C] hover:bg-[#262522] text-white'
                        }`}
                      >
                        <span>
                          {cardHasTrial
                            ? `Start ${trialDays}-day free trial`
                            : paymentsEnabled || loadingConfig
                            ? `Upgrade to ${p.name}`
                            : `Request ${p.name}`}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                      {cardHasTrial && (
                        <button
                          type="button"
                          onClick={() => handleSelectPlan(p.name, false)}
                          className={`w-full text-[11px] font-medium py-1 transition-colors cursor-pointer ${
                            isPopular
                              ? 'text-[#B5B2A8] hover:text-white'
                              : 'text-[#6B675C] hover:text-[#0D0D0C]'
                          }`}
                        >
                          Or skip trial &amp; pay today
                        </button>
                      )}
                    </>
                  ) : (
                    <a
                      href={`mailto:${supportEmail}?subject=Enterprise%20Tier%20Inquiry`}
                      className="w-full py-2.5 px-4 text-xs font-bold rounded-xl border border-[#0D0D0C] bg-white hover:bg-[#0D0D0C] hover:text-white text-[#0D0D0C] flex items-center justify-center gap-2 transition-all"
                    >
                      <span>Contact sales</span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* VIEW 2: Approved Column-Based Checkout — Single White Order Summary Card + Clean Bottom Payment Footer */}
      {effectiveStep === 'checkout' && (
        <div className="space-y-5">
          {/* Header */}
          <div className="space-y-2.5">
            <HeadingBackButton onClick={handleBackToPlans} label="Back to plans" />

            <div>
              <h1 className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-[#0D0D0C] font-sans leading-tight">
                {isStartingTrial
                  ? `Start ${trialDays}-day free trial`
                  : `Upgrade to ${activeSelectedPlan.name}`}
              </h1>
              <p className="text-xs text-[#6B675C] mt-1 truncate">
                {user?.email || 'Your workspace account'}
              </p>
            </div>
          </div>

          {/* Paid Mode / Assisted / Manual Inputs (Zero Billing Cycle Row, Zero Nested Card Clutter) */}
          {loadingConfig ? (
            <div className="py-2 flex items-center gap-2.5 text-xs text-[#6B675C]">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#0D0D0C]" />
              <span>Preparing checkout...</span>
            </div>
          ) : !paymentsEnabled ? (
            <div className="pt-3 border-t border-[#E4E0D4] space-y-1.5 text-xs text-[#5C594F]">
              <div className="font-semibold text-[#0D0D0C]">Assisted workspace activation</div>
              <p className="leading-relaxed">
                Online self-serve checkout is paused right now. Contact {supportEmail} and we will activate your {activeSelectedPlan.name} plan immediately.
              </p>
            </div>
          ) : supportsRecurring && !isStartingTrial ? (
            <div className="pt-3 border-t border-[#E4E0D4] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-semibold text-[#0D0D0C]">Renewal</span>
                <div className="inline-flex items-center gap-4 text-xs">
                  <button
                    type="button"
                    onClick={() => handleCheckoutModeChange('recurring')}
                    className={`inline-flex items-center gap-2 cursor-pointer ${
                      resolvedCheckoutOption === 'recurring'
                        ? 'font-semibold text-[#0D0D0C]'
                        : 'font-medium text-[#6B675C] hover:text-[#0D0D0C]'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full shrink-0 transition-colors ${
                        resolvedCheckoutOption === 'recurring'
                          ? 'border-[5px] border-[#0D0D0C] bg-[#C8F031]'
                          : 'border border-[#B9B4A6] bg-white'
                      }`}
                    />
                    <span>Auto-renew</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCheckoutModeChange('one_time')}
                    className={`inline-flex items-center gap-2 cursor-pointer ${
                      resolvedCheckoutOption === 'one_time'
                        ? 'font-semibold text-[#0D0D0C]'
                        : 'font-medium text-[#6B675C] hover:text-[#0D0D0C]'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full shrink-0 transition-colors ${
                        resolvedCheckoutOption === 'one_time'
                          ? 'border-[5px] border-[#0D0D0C] bg-[#C8F031]'
                          : 'border border-[#B9B4A6] bg-white'
                      }`}
                    />
                    <span>One-time pass</span>
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B675C]">
                <span>
                  {resolvedCheckoutOption === 'recurring'
                    ? `Renews automatically each ${isAnnual ? 'year' : 'month'}. Cancel anytime in 1 click.`
                    : `Single ${isAnnual ? '12-month' : '1-month'} access with zero automatic renewal.`}
                </span>
                {canStartTrialForSelectedPlan && (
                  <button
                    type="button"
                    onClick={() => handleCheckoutModeChange('trial')}
                    className="font-semibold text-[#1F5A3A] hover:underline cursor-pointer shrink-0"
                  >
                    Try {trialDays} days free →
                  </button>
                )}
              </div>
            </div>
          ) : null}

          {/* Manual UPI / Bank Transfer Input if activeProvider is upi_qr or manual */}
          {paymentsEnabled && (activeProvider === 'upi_qr' || activeProvider === 'manual') && (
            <div className="pt-4 border-t border-[#E4E0D4] space-y-3 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold text-[#0D0D0C]">
                  {activeProvider === 'upi_qr' ? 'UPI payment details' : 'Bank transfer reference'}
                </span>
                {previewUpiUrl && (
                  <a
                    href={previewUpiUrl}
                    className="inline-flex items-center gap-1 font-semibold text-[#1F5A3A] hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>Open UPI app</span>
                  </a>
                )}
              </div>

              {activeProvider === 'upi_qr' && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[#5C594F]">
                  <span>UPI ID: <strong className="text-[#0D0D0C] select-all">{billingConfig?.upi?.vpa || 'Contact support'}</strong></span>
                  <span>Payee: <strong className="text-[#0D0D0C]">{billingConfig?.upi?.payeeName || siteConfig.company}</strong></span>
                </div>
              )}

              <div>
                <label
                  htmlFor="upgrade-utr-input"
                  className="text-xs font-semibold text-[#0D0D0C] block mb-1.5"
                >
                  {activeProvider === 'upi_qr'
                    ? '12-digit UPI UTR / Reference number'
                    : 'Transaction / Invoice reference ID'}
                </label>
                <input
                  id="upgrade-utr-input"
                  type="text"
                  value={utrReference}
                  onChange={(e) => setUtrReference(e.target.value)}
                  placeholder={
                    activeProvider === 'upi_qr'
                      ? 'e.g. 431518920411'
                      : 'Enter bank reference number'
                  }
                  className="w-full text-sm bg-white px-3.5 py-2.5 rounded-xl border border-[#DCD8CB] focus:border-[#0D0D0C] text-[#0D0D0C] focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* THE ONLY WHITE CARD: Order Summary */}
          <aside className="bg-white rounded-2xl border border-[#E2DFD3] p-6 sm:p-7 shadow-[0_14px_34px_-18px_rgba(13,13,12,0.12)] space-y-5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-xs font-semibold text-[#6B675C]">Order summary</span>
              <span className="text-sm font-bold text-[#0D0D0C] font-sans tabular-nums whitespace-nowrap">
                {selectedHasDiscount && typeof selectedBasePerMonth === 'number' && (
                  <span className="text-xs line-through text-[#8E8B80] font-normal mr-1.5">
                    {formatPlanCurrency(selectedBasePerMonth, checkoutCurrency)}
                  </span>
                )}
                {typeof selectedEffectivePerMonth === 'number'
                  ? `${formatPlanCurrency(selectedEffectivePerMonth, checkoutCurrency)}/mo`
                  : selectedEffectivePerMonth}
              </span>
            </div>

            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-[#0D0D0C] font-sans">
                {activeSelectedPlan.name} Plan
              </h2>
              <p className="text-xs text-[#6B675C] mt-1">
                {isAnnual ? 'Annual' : 'Monthly'} billing · {selectedMeta.projects.toLowerCase()} ·{' '}
                {selectedMeta.deps.toLowerCase()} · {selectedMeta.scan.toLowerCase()}
              </p>
            </div>

            <div className="border-t border-[#ECE9DF] pt-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between text-[#5C594F]">
                <span>
                  {activeSelectedPlan.name} ({isAnnual ? '12 months' : '1 month'})
                </span>
                <span className="font-semibold text-[#0D0D0C] tabular-nums">
                  {formatPlanCurrency(selectedBaseTotal, checkoutCurrency)}
                </span>
              </div>

              {selectedHasDiscount && (
                <div className="flex items-center justify-between text-[#1F5A3A]">
                  <span>Annual savings ({selectedDiscountPercent}% off)</span>
                  <span className="font-semibold tabular-nums">
                    -{formatPlanCurrency(selectedSavingsTotal, checkoutCurrency)}
                  </span>
                </div>
              )}

              {isStartingTrial && (
                <div className="flex items-center justify-between text-[#1F5A3A]">
                  <span>{trialDays}-day free trial</span>
                  <span className="font-semibold tabular-nums">
                    -{formatPlanCurrency(selectedFinalTotal, checkoutCurrency)}
                  </span>
                </div>
              )}
            </div>

            {/* Trial Schedule Moved Inside Order Summary Card */}
            {supportsRecurring && isStartingTrial && (
              <div className="border-t border-[#ECE9DF] pt-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-4">
                  <span className="font-semibold text-[#0D0D0C]">Today</span>
                  <span className="font-bold text-[#1F5A3A]">
                    {formatPlanCurrency(0, checkoutCurrency)} due · Instant access
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="font-semibold text-[#0D0D0C]">Starts {trialEndLabel}</span>
                  <span className="text-[#5C594F] tabular-nums">
                    {formatPlanCurrency(selectedFinalTotal, checkoutCurrency)}/{isAnnual ? 'yr' : 'mo'} · Cancel anytime
                  </span>
                </div>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => handleCheckoutModeChange('recurring')}
                    className="text-xs font-semibold text-[#1F5A3A] hover:underline cursor-pointer"
                  >
                    Skip trial &amp; pay {formatPlanCurrency(selectedFinalTotal, checkoutCurrency)} today instead →
                  </button>
                </div>
              </div>
            )}

            <div className="border-t border-dashed border-[#DFDBD0] pt-4 flex items-end justify-between gap-4">
              <div>
                <div className="text-sm font-bold text-[#0D0D0C]">Due today</div>
                <div className="text-xs text-[#6B675C] mt-0.5 tabular-nums">
                  {isStartingTrial
                    ? `Then ${formatPlanCurrency(selectedFinalTotal, checkoutCurrency)}/${
                        isAnnual ? 'yr' : 'mo'
                      } on ${trialEndLabel}`
                    : effectiveBillingMode === 'recurring'
                    ? `Auto-renews ${isAnnual ? 'annually' : 'monthly'}`
                    : 'One-time pass · no auto-debit'}
                </div>
              </div>
              <div className="text-3xl font-extrabold tracking-tight text-[#0D0D0C] font-sans tabular-nums leading-none shrink-0">
                {formatPlanCurrency(dueTodayTotal, checkoutCurrency)}
              </div>
            </div>

            {/* Inline Diagnostic Error */}
            {checkoutError && (
              <div className="p-3.5 rounded-xl border border-[#D8341B]/25 bg-[#FDE7E2] text-[#9E210F] text-xs space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{checkoutError}</span>
                </div>
                <div className="pl-6">
                  <button
                    type="button"
                    onClick={handleConfirmUpgrade}
                    disabled={isUpgrading}
                    className="font-bold underline cursor-pointer text-[#0D0D0C]"
                  >
                    Try again
                  </button>
                </div>
              </div>
            )}

            {/* Primary Action */}
            <div>
              {paymentsEnabled ? (
                <Button
                  variant="primary"
                  onClick={handleConfirmUpgrade}
                  disabled={isUpgrading || loadingConfig}
                  className="w-full h-12 px-5 text-sm font-bold rounded-xl flex items-center justify-center gap-2"
                >
                  {isUpgrading && (
                    <div className="w-4 h-4 border-2 border-[#0D0D0C] border-t-transparent rounded-full animate-spin shrink-0" />
                  )}
                  <span>{primaryCtaLabel}</span>
                  {!isUpgrading && <ArrowRight className="w-4 h-4 shrink-0" />}
                </Button>
              ) : (
                <a
                  href={`mailto:${supportEmail}?subject=${encodeURIComponent(
                    `${siteConfig.name} ${activeSelectedPlan.name} Tier Upgrade (${user?.email || ''})`
                  )}`}
                  className="w-full h-12 inline-flex items-center justify-center gap-2 px-5 rounded-xl bg-[#0D0D0C] text-[#C8F031] text-sm font-bold hover:bg-[#262522] transition-colors"
                >
                  <Mail className="w-4 h-4 shrink-0" />
                  <span>Contact {supportEmail}</span>
                </a>
              )}
            </div>

            <p className="text-xs text-[#7A766B] text-center">
              By continuing, you agree to our{' '}
              <Link to="/terms" className="underline text-[#0D0D0C]">
                Terms
              </Link>{' '}
              &amp;{' '}
              <Link to="/refund-policy" className="underline text-[#0D0D0C]">
                Refund Policy
              </Link>
              .
            </p>
          </aside>

          {/* Bottom Payment & Trust Footer */}
          {paymentsEnabled && (activeProvider === 'razorpay' || activeProvider === 'stripe') && (
            <footer className="pt-1 px-1 flex flex-col items-center text-center gap-2">
              <div className="inline-flex flex-wrap items-center justify-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#1F5A3A]">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>Secured by {providerFriendlyName}</span>
                </span>
                <span className="text-[#C8C3B4]" aria-hidden="true">·</span>
                <span className="text-[#5C594F]">
                  {activeProvider === 'razorpay'
                    ? 'Opens securely on this page'
                    : 'Encrypted Stripe checkout'}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs text-[#5C594F]">
                {(activeProvider === 'razorpay'
                  ? checkoutCurrency === 'INR'
                    ? isStartingTrial
                      ? ['UPI AutoPay', 'Cards']
                      : ['UPI', 'Cards', 'NetBanking', 'Wallets']
                    : ['Visa', 'Mastercard', 'Amex']
                  : ['Cards', 'Apple Pay', 'Google Pay']
                ).map((method) => (
                  <span
                    key={method}
                    className="px-2.5 py-0.5 rounded-full bg-[#ECE9DF] font-medium text-[#3E3C35]"
                  >
                    {method}
                  </span>
                ))}
              </div>
            </footer>
          )}
        </div>
      )}

      {/* VIEW 3: Clean Confirmation Screen */}
      {effectiveStep === 'success' && (
        <div className="bg-white rounded-2xl border border-[#DFDBD0] p-8 sm:p-12 text-center space-y-6 shadow-xs max-w-xl mx-auto">
          <div className="w-14 h-14 bg-[#C8F031] text-[#0D0D0C] rounded-2xl flex items-center justify-center mx-auto shadow-sm">
            <ShieldCheck className="w-7 h-7" />
          </div>

          <div className="space-y-2">
            <h2 className="text-2xl font-extrabold font-sans text-[#0D0D0C]">
              {verificationStatus === 'completed'
                ? completedIsTrial
                  ? `${trialDays}-day ${activeSelectedPlan.name} trial started`
                  : `${activeSelectedPlan.name} plan activated`
                : 'Payment reference received'}
            </h2>
            <p className="text-sm text-[#6B675C] leading-relaxed">
              {verificationStatus === 'completed'
                ? completedIsTrial && completedTrialEndsAt
                  ? `Your trial runs through ${new Date(
                      completedTrialEndsAt
                    ).toLocaleDateString()}. Manage or cancel auto-renew anytime in Settings.`
                  : 'Your increased quotas and scan cadence are now live across all projects.'
                : 'Our team is verifying your payment reference. Your workspace will upgrade shortly.'}
            </p>
          </div>

          <div className="inline-flex items-center gap-2.5 bg-[#FAF9F5] border border-[#DFDBD0] rounded-xl px-4 py-2.5 text-xs font-medium text-[#0D0D0C]">
            <ShieldCheck className="w-4 h-4 text-[#1F5A3A] shrink-0" />
            <span>{activeSelectedPlan.limits}</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button
              variant="outline"
              onClick={() => navigate('/app')}
              className="py-2.5 px-5 text-xs font-semibold"
            >
              Go to overview
            </Button>
            <Button
              variant="primary"
              onClick={() => navigate('/app/settings')}
              className="py-2.5 px-5 text-xs font-bold"
            >
              Workspace settings
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
