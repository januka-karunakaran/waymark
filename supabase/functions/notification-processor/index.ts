// Feature 06.2: Fail-closed Trusted Notification Outbox Processor
// Requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in environment.

export interface OutboxEventRecord {
  id: string;
  event_id: string;
  event_source: string;
  event_type: string;
  user_id: string;
  category: string;
  priority: string;
  payload: Record<string, unknown>;
}

const SENSITIVE_KEYS = new Set([
  'qrpayload',
  'qrsecret',
  'paymenttoken',
  'cardnumber',
  'cvv',
  'authtoken',
  'signingkey',
  'rawsecret',
]);

export function sanitizeOutboxPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (!SENSITIVE_KEYS.has(k.toLowerCase().replace(/[_-]/g, ''))) {
      clean[k] = v;
    }
  }
  return clean;
}

export async function handleNotificationProcessorRequest(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return new Response(
    JSON.stringify({
      status: 'NOT_CONFIGURED',
      message: 'Notification processor requires live Supabase service-role runtime.',
    }),
    {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}
