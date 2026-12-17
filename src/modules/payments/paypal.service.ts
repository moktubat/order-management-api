import { env } from '../../config/env';
import { ApiError } from '../../utils/ApiError';

const PAYPAL_BASE_URL =
  env.PAYPAL_MODE === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';

const assertConfigured = () => {
  if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_CLIENT_SECRET) {
    throw ApiError.serviceUnavailable(
      'PayPal is not configured. Set PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET in .env',
    );
  }
};

/** OAuth2 client-credentials token (cached until shortly before expiry). */
let cachedToken: { value: string; expiresAt: number } | null = null;

const getAccessToken = async (): Promise<string> => {
  assertConfigured();
  if (cachedToken && cachedToken.expiresAt > Date.now() + 30_000) {
    return cachedToken.value;
  }

  const credentials = Buffer.from(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`).toString('base64');

  const response = await fetch(`${PAYPAL_BASE_URL}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });

  if (!response.ok) {
    const detail = await response.text();
    throw ApiError.serviceUnavailable(`PayPal authentication failed: ${detail.slice(0, 200)}`);
  }

  const data = (await response.json()) as { access_token: string; expires_in: number };
  cachedToken = {
    value: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
  return cachedToken.value;
};

const paypalRequest = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const token = await getAccessToken();
  const response = await fetch(`${PAYPAL_BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });

  const text = await response.text();
  const body = text ? JSON.parse(text) : {};

  if (!response.ok) {
    const message =
      (body as { message?: string; error_description?: string }).message ??
      (body as { error_description?: string }).error_description ??
      `PayPal request failed with status ${response.status}`;
    throw ApiError.serviceUnavailable(`PayPal error: ${message}`);
  }

  return body as T;
};

interface PayPalOrderResponse {
  id: string;
  status: string;
  links: Array<{ href: string; rel: string; method: string }>;
}

/** Creates a PayPal order and returns the approval URL the buyer must visit. */
export const createPayPalOrder = async ({
  orderId,
  amount,
  currency = 'USD',
}: {
  orderId: string;
  amount: number;
  currency?: string;
}): Promise<{ paypalOrderId: string; approvalUrl: string }> => {
  const result = await paypalRequest<PayPalOrderResponse>('/v2/checkout/orders', {
    method: 'POST',
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [
        {
          reference_id: orderId,
          description: `Order ${orderId}`,
          amount: { currency_code: currency.toUpperCase(), value: amount.toFixed(2) },
        },
      ],
      application_context: {
        brand_name: 'Realtime Orders',
        user_action: 'PAY_NOW',
      },
    }),
  });

  const approvalUrl = result.links.find((link) => link.rel === 'approve' || link.rel === 'payer-action')?.href;
  if (!approvalUrl) {
    throw ApiError.serviceUnavailable('PayPal did not return an approval URL');
  }

  return { paypalOrderId: result.id, approvalUrl };
};

/** Captures a previously approved PayPal order (server-side money movement). */
export const capturePayPalOrder = async (paypalOrderId: string): Promise<PayPalOrderResponse> =>
  paypalRequest<PayPalOrderResponse>(`/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {
    method: 'POST',
    body: JSON.stringify({}),
  });

interface WebhookHeaders {
  transmissionId?: string;
  transmissionTime?: string;
  transmissionSig?: string;
  certUrl?: string;
  authAlgo?: string;
}

/**
 * Validates the webhook through PayPal's verification endpoint.
 * Never mark an order paid from an unverified payload.
 */
export const verifyPayPalWebhook = async (
  headers: WebhookHeaders,
  event: unknown,
): Promise<boolean> => {
  if (!env.PAYPAL_WEBHOOK_ID) {
    throw ApiError.serviceUnavailable('PAYPAL_WEBHOOK_ID is not configured');
  }
  if (!headers.transmissionId || !headers.transmissionTime || !headers.transmissionSig || !headers.certUrl || !headers.authAlgo) {
    return false;
  }

  const result = await paypalRequest<{ verification_status: string }>(
    '/v1/notifications/verify-webhook-signature',
    {
      method: 'POST',
      body: JSON.stringify({
        auth_algo: headers.authAlgo,
        cert_url: headers.certUrl,
        transmission_id: headers.transmissionId,
        transmission_sig: headers.transmissionSig,
        transmission_time: headers.transmissionTime,
        webhook_id: env.PAYPAL_WEBHOOK_ID,
        webhook_event: event,
      }),
    },
  );

  return result.verification_status === 'SUCCESS';
};
