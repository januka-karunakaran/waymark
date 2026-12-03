/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.1: Payment Service Factory & Exports
 */

import { PaymentService } from './PaymentService';
import { UnavailablePaymentService } from './UnavailablePaymentService';

export * from './PaymentService';
export * from './UnavailablePaymentService';
export * from './RemotePaymentService';
export * from '../types/paymentTypes';
export * from '../types/checkoutTypes';
export * from '../validation/paymentValidation';
export * from '../validation/checkoutUrlValidation';

/**
 * Production default factory returns UnavailablePaymentService until an approved
 * payment gateway and server-side checkout backend are configured.
 */
export function createPaymentService(): PaymentService {
  return new UnavailablePaymentService();
}
