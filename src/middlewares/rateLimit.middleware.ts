import rateLimit from 'express-rate-limit';

const jsonLimitResponse = (message: string) => ({
  success: false,
  message,
});

/** Broad limiter applied to the whole API. */
export const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: jsonLimitResponse('Too many requests, please try again later'),
});

/** Brute-force protection for register/login. */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: jsonLimitResponse('Too many authentication attempts, try again in 15 minutes'),
});

/** Protects the paid-per-token AI endpoint. */
export const chatbotLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: jsonLimitResponse('Slow down — too many chatbot messages per minute'),
});
