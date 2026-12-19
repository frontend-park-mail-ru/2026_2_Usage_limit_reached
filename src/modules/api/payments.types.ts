export type PaymentStatus = 'pending' | 'processing' | 'paid' | 'failed' | 'canceled';

export interface PaymentResult {
  payment_order_id: string;
  status: PaymentStatus;
  confirmation_url?: string;
}
