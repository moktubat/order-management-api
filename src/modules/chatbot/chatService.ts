import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { ApiError } from '../../utils/ApiError';

type ChatTurn = { role: 'user' | 'assistant'; content: string };
type ProviderMessage = { role: 'system' | 'user' | 'assistant'; content: string };

/** Number of previous messages replayed as short-term memory. */
const MEMORY_MESSAGES = 3;

const SYSTEM_PROMPT = `You are "ShopBot", the support assistant for an online electronics store.
Help customers with product questions, orders, payments and shipping.

Store facts you can rely on:
- Products include the X500 gaming mouse, mechanical keyboards, and 27" 1440p monitors.
- Payment methods: card via Stripe, or PayPal.
- Orders are created with status "pending", move to "processing" once payment is confirmed,
  then "shipped", then "delivered".
- Payments are confirmed by the payment provider's webhook, not by the browser.
- Shipping takes 3-5 business days. Returns are accepted within 30 days.

Rules:
- Keep answers short (2-4 sentences) and specific.
- If you don't know something (for example a customer's own order status), say so and
  tell them to check their order page or contact support@example.com.
- Never invent prices, tracking numbers or delivery dates.`;

const callGroq = async (messages: ProviderMessage[]): Promise<string> => {
  if (!env.GROQ_API_KEY) {
    throw ApiError.serviceUnavailable(
      'Chatbot is not configured: set GROQ_API_KEY (free key at https://console.groq.com/keys) or switch AI_PROVIDER=openrouter',
    );
  }

  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GROQ_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: env.GROQ_MODEL,
      messages,
      temperature: 0.4,
      max_tokens: 400,
    }),
    signal: AbortSignal.timeout(20_000),
  });

  return parseOpenAiCompatibleResponse(response, 'Groq');
};

const callOpenRouter = async (messages: ProviderMessage[]): Promise<string> => {
  if (!env.OPENROUTER_API_KEY) {
    throw ApiError.serviceUnavailable(
      'Chatbot is not configured: set OPENROUTER_API_KEY (https://openrouter.ai/keys) or switch AI_PROVIDER=groq',
    );
  }

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://example.com',
      'X-Title': 'Realtime Orders API',
    },
    body: JSON.stringify({
      model: env.OPENROUTER_MODEL,
      messages,
      temperature: 0.4,
      max_tokens: 400,
    }),
    signal: AbortSignal.timeout(25_000),
  });

  return parseOpenAiCompatibleResponse(response, 'OpenRouter');
};

/** Both Groq and OpenRouter speak the OpenAI chat-completions format. */
const parseOpenAiCompatibleResponse = async (response: Response, provider: string): Promise<string> => {
  if (!response.ok) {
    const detail = await response.text();
    console.error(`[chatbot] ${provider} error ${response.status}: ${detail.slice(0, 300)}`);
    throw ApiError.serviceUnavailable(`${provider} request failed (status ${response.status})`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  const reply = data.choices?.[0]?.message?.content?.trim();
  if (!reply) {
    throw ApiError.serviceUnavailable(`${provider} returned an empty answer`);
  }
  return reply;
};

const generateAnswer = async (messages: ProviderMessage[]): Promise<string> =>
  env.AI_PROVIDER === 'openrouter' ? callOpenRouter(messages) : callGroq(messages);

export const chatService = {
  /**
   * Answers a user message with the free AI provider and keeps the last few
   * turns in PostgreSQL as short-term memory.
   */
  async reply(userId: string, message: string): Promise<{ reply: string }> {
    const history = await prisma.chatMessage.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: MEMORY_MESSAGES,
    });

    const turns: ChatTurn[] = history
      .reverse()
      .map((entry) => ({ role: entry.role === 'user' ? 'user' : 'assistant', content: entry.content }));

    const messages: ProviderMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...turns,
      { role: 'user', content: message },
    ];

    const reply = await generateAnswer(messages);

    // Store both sides of the exchange. A failed write must not lose the answer,
    // so it is logged rather than thrown.
    try {
      await prisma.chatMessage.createMany({
        data: [
          { userId, role: 'user', content: message },
          { userId, role: 'assistant', content: reply },
        ],
      });
    } catch (error) {
      console.error('[chatbot] failed to persist conversation', error);
    }

    return { reply };
  },

  async history(userId: string, limit = 20) {
    const rows = await prisma.chatMessage.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.reverse();
  },
};
