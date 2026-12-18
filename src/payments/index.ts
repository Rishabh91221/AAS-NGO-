// Chooses the gateway from configuration. Business code only sees PaymentProvider.
import type { Env } from '../types';
import { razorpayProvider, type PaymentProvider } from './razorpay';
import { cashfreeProvider } from './cashfree';

export function activeProvider(env: Env): PaymentProvider {
  return env.PAYMENT_PROVIDER === 'cashfree' ? cashfreeProvider(env) : razorpayProvider(env);
}
