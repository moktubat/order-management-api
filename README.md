# Real-Time Order Management, Payments & AI Chatbot API

Backend-only API in **Node.js + Express + TypeScript + Prisma (PostgreSQL)** with:

- JWT authentication (bcrypt-hashed passwords, USER/ADMIN roles)
- Order creation with server-side total calculation
- **Stripe** PaymentIntents (returns `clientSecret`) and **PayPal** Orders (returns `approvalUrl`)
- **Signature-verified webhooks** that are the only thing allowed to mark an order paid
- **Socket.io** real-time `orderUpdate` events, authenticated with a JWT
- **AI chatbot** on a free model (Groq LLaMA 3.1 or OpenRouter free models) with last-3-message memory
- Zod validation, central error handler, rate limiting, Docker, Postman collection

---

## 1. Tech stack

| Concern | Choice |
| --- | --- |
| Runtime | Node.js 20+ |
| Framework | Express 4 + TypeScript |
| ORM / DB | Prisma + PostgreSQL (MongoDB notes below) |
| Auth | JWT (`jsonwebtoken`) + bcryptjs |
| Realtime | Socket.io |
| Payments | Stripe SDK + PayPal REST API v2 |
| Validation | Zod |
| AI | Groq (free tier) or OpenRouter `:free` models |

---

## 2. Project structure

```
prisma/
  schema.prisma          # User, Order, OrderItem, ChatMessage
  seed.ts                # creates/promotes the admin account
src/
  app.ts                 # express app (webhooks before json parser)
  server.ts              # http server + socket.io + graceful shutdown
  config/env.ts          # zod-validated environment
  lib/prisma.ts          # PrismaClient singleton
  middlewares/
    auth.middleware.ts   # authenticate + requireAdmin (RBAC)
    validate.middleware.ts
    error.middleware.ts  # central error handler + 404
    rateLimit.middleware.ts
  routes/index.ts        # /auth /orders /chatbot
  modules/
    auth/                # auth.controller | auth.service | auth.routes | auth.schema
    orders/              # order.controller | order.service | order.routes | order.schema
    payments/
      stripe.service.ts
      paypal.service.ts
      webhook.controller.ts   # signature verification + status updates
      webhook.routes.ts
    chatbot/
      chatService.ts     # AI provider + memory
      chatbot.controller.ts | chatbot.routes.ts | chatbot.schema.ts
  socket/index.ts        # JWT handshake auth, rooms, emitOrderUpdate()
  utils/                 # ApiError, asyncHandler, jwt, serialize
  types/express.d.ts     # req.user typing
```

Module layout is `*.controller.ts` / `*.service.ts` / `*.routes.ts` / `*.schema.ts` inside `src/modules/*`, which satisfies the required `routes / modules / controllers / services / middlewares / socket / utils` split.

---

## 3. Setup

```bash
git clone <your-repo-url>
cd realtime-order-payments-api
npm install
cp .env.example .env       # then fill in the values below
```

### Database

```bash
# with Docker (Postgres on :5432)
docker compose up -d postgres

# create the tables
npm run prisma:migrate     # prisma migrate dev --name init
npm run seed               # creates the admin user (optional)
npm run dev                # http://localhost:4000
```

Or run the whole stack (API + Postgres) in Docker:

```bash
docker compose up --build
```

**MongoDB instead of PostgreSQL:** set `provider = "mongodb"` in `prisma/schema.prisma`, remove the `@db.Decimal(10,2)` attributes (keep `Decimal`), set `DATABASE_URL` to your Mongo connection string, then `npx prisma db push`.

---

## 4. Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `NODE_ENV` | no | `development` \| `production` |
| `PORT` | no | Default `4000` |
| `CLIENT_URL` | no | Allowed CORS/Socket.io origins, comma separated. `*` allows all |
| `DATABASE_URL` | **yes** | PostgreSQL connection string |
| `JWT_SECRET` | **yes** | ≥ 16 chars; `openssl rand -hex 32` |
| `JWT_EXPIRES_IN` | no | Default `7d` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | no | Used by `npm run seed` |
| `STRIPE_SECRET_KEY` | for Stripe | `sk_test_...` |
| `STRIPE_WEBHOOK_SECRET` | for Stripe | `whsec_...` from `stripe listen` or the dashboard |
| `PAYPAL_CLIENT_ID` / `PAYPAL_CLIENT_SECRET` | for PayPal | Sandbox app credentials |
| `PAYPAL_MODE` | no | `sandbox` (default) or `live` |
| `PAYPAL_WEBHOOK_ID` | for PayPal | Webhook ID from the PayPal dashboard |
| `AI_PROVIDER` | no | `groq` (default) or `openrouter` |
| `GROQ_API_KEY` / `GROQ_MODEL` | for Groq | Free key: https://console.groq.com/keys |
| `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | for OpenRouter | https://openrouter.ai/keys |

The app validates env at boot and exits with a readable list of problems instead of crashing later.

---

## 5. API reference

Base URL: `http://localhost:4000`. Successful responses are `{ "success": true, "data": ... }`;
errors are `{ "success": false, "message": "...", "details"?: ... }`.

### Auth

| Method | Path | Auth | Body |
| --- | --- | --- | --- |
| POST | `/auth/register` | – | `{ "name", "email", "password" }` |
| POST | `/auth/login` | – | `{ "email", "password" }` |
| GET | `/auth/me` | Bearer | – |

`register` → `201 { success, data: { token, user } }`. Send the token as `Authorization: Bearer <token>`.

### Orders

| Method | Path | Auth | Body / Notes |
| --- | --- | --- | --- |
| POST | `/orders` | Bearer | `{ "items": [{ "title", "price", "quantity" }], "paymentMethod": "stripe" \| "paypal" }` |
| GET | `/orders` | Bearer | Current user's orders |
| GET | `/orders/:id` | Bearer | Single order (owner only) |
| PATCH | `/orders/:id/status` | Bearer + **ADMIN** | `{ "orderStatus": "shipped" }` |

Create order — the server computes `totalAmount`, persists the order, then initializes the provider:

```jsonc
// Stripe
{
  "success": true,
  "data": {
    "order": { "id": "clx...", "totalAmount": 120, "paymentStatus": "pending", "orderStatus": "pending", "items": [...] },
    "payment": { "provider": "stripe", "clientSecret": "pi_3P..._secret_...", "paymentIntentId": "pi_3P..." }
  }
}
```

```jsonc
// PayPal
{
  "success": true,
  "data": {
    "order": { "...": "..." },
    "payment": {
      "provider": "paypal",
      "approvalUrl": "https://www.sandbox.paypal.com/checkoutnow?token=...",
      "paypalOrderId": "5O190127TN364715T"
    }
  }
}
```

If the provider call fails, the order is kept with `paymentStatus: "failed"` and the provider error is returned.

### Chatbot

| Method | Path | Auth | Body |
| --- | --- | --- | --- |
| POST | `/chatbot` | Bearer | `{ "message": "Which product is best for gaming?" }` |
| GET | `/chatbot/history` | Bearer | – |

Response: `{ "reply": "The gaming mouse X500 is recommended for fast response." }`

The last 3 messages are replayed as context and every exchange is stored in `ChatMessage`.

### Webhooks (no Bearer token — provider-signed)

| Method | Path |
| --- | --- |
| POST | `/webhooks/stripe` |
| POST | `/webhooks/paypal` |

Verified Stripe `payment_intent.succeeded` sets `paymentStatus = "paid"`, `orderStatus = "processing"` and emits `orderUpdate`.
`payment_intent.payment_failed` sets `paymentStatus = "failed"`.

PayPal: `CHECKOUT.ORDER.APPROVED` (captures the payment server-side), `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.DENIED`, `PAYMENT.CAPTURE.REVERSED`.

Both handlers are **idempotent** — providers retry, and a repeated paid event will not re-emit.

### Health

`GET /health` → `{ success: true, status: "ok", uptime, timestamp }`

---

## 6. Real-time updates (Socket.io)

The server listens on the same HTTP port. Authenticate with the JWT — any of these work:

```js
import { io } from 'socket.io-client';

const socket = io('http://localhost:4000', { auth: { token: '<jwt>' } });
// or: io(`http://localhost:4000?token=${jwt}`)
// or: io(url, { extraHeaders: { Authorization: `Bearer ${jwt}` } })

socket.on('connected', ({ userId }) => console.log('authenticated as', userId));

socket.on('orderUpdate', (payload) => {
  // { orderId, status, orderStatus, paymentStatus, totalAmount, updatedAt }
  console.log('order changed', payload);
});
```

Each socket joins a room named after its user id, and the server emits with
`io.to(userId).emit('orderUpdate', { orderId, status })` when a webhook marks the order paid
or an admin changes its status. A socket without a valid token is rejected during the handshake.

---

## 7. Testing the webhooks

Signature verification needs the **raw** body, so test with real provider tooling — not with a hand-written `curl` that re-serializes JSON.

### Stripe (local)

```bash
# 1. install the Stripe CLI and log in
stripe login

# 2. forward events to your local server (prints a whsec_... secret)
stripe listen --forward-to localhost:4000/webhooks/stripe

# 3. put that secret in .env as STRIPE_WEBHOOK_SECRET and restart the API

# 4. create an order (POST /orders with paymentMethod "stripe") to get a clientSecret,
#    then confirm the PaymentIntent however you like, or just trigger an event:
stripe trigger payment_intent.succeeded
```

Watch the server log and the connected socket: `paymentStatus` becomes `paid`, `orderStatus` becomes `processing`, and `orderUpdate` fires.

### PayPal

```bash
# Expose your local server
ngrok http 4000
```

In the PayPal developer dashboard → your app → Webhooks, add
`https://<your-ngrok-domain>/webhooks/paypal` and subscribe to:

- `Checkout order approved`
- `Payment capture completed`
- `Payment capture denied`

Copy the generated **Webhook ID** into `PAYPAL_WEBHOOK_ID`. Then create a PayPal order, open the
returned `approvalUrl`, log in with a sandbox buyer account, and approve. The webhook fires, the API
captures the payment, marks the order paid, and pushes `orderUpdate` over the socket.

> A PayPal webhook whose signature fails returns `400 Invalid PayPal webhook signature` and changes nothing.

### Manually replaying a signed Stripe event

```bash
PAYLOAD='{"id":"evt_test","type":"payment_intent.succeeded","data":{"object":{"id":"pi_test","metadata":{"orderId":"YOUR_ORDER_ID"}}}}'
SIG=$(printf '%s' "$PAYLOAD" | openssl dgst -sha256 -hmac "$STRIPE_WEBHOOK_SECRET" -hex | sed 's/^.* //')
TS=$(date +%s)
curl -X POST localhost:4000/webhooks/stripe \
  -H "Content-Type: application/json" \
  -H "stripe-signature: t=$TS,v1=$(printf '%s' "$TS.$PAYLOAD" | openssl dgst -sha256 -hmac "$STRIPE_WEBHOOK_SECRET" | sed 's/^.* //')" \
  -d "$PAYLOAD"
```

---

## 8. Postman

Import `postman_collection.json`. Set the collection variables:

- `baseUrl` — `http://localhost:4000`
- `userToken`, `adminToken`, `orderId` — filled automatically by the login/register/create-order requests' test scripts.

Run order: **Register → Login → Create Order → Admin Login → Update Order Status**.

---

## 9. Deployment

The app is a long-running server with WebSockets, so use a host that supports them:

- **Render / Railway / Fly.io** — Dockerfile included. Set all env vars, add a PostgreSQL add-on, and let `prisma migrate deploy` run on start (it's in the Dockerfile `CMD`).
- **Socket.io** works out of the box on Render/Railway with WebSocket support enabled.
- Point provider webhooks at `https://<your-domain>/webhooks/stripe` and `/webhooks/paypal`.
- Set `CLIENT_URL` to your frontend origin instead of `*`.
- Serverless platforms (Vercel/Netlify functions) are **not suitable** here: persistent Socket.io connections need a long-running process.

---

## 10. Security notes

- Passwords hashed with bcrypt (12 rounds); login responses never reveal whether an email exists.
- Payment state changes only from signature-verified webhooks — the frontend cannot mark an order paid.
- Stripe and PayPal webhooks are mounted before `express.json()` so signatures verify against raw bytes.
- Users can only read their own orders; `PATCH /orders/:id/status` requires the `ADMIN` role.
- Rate limits: 300 req/15 min globally, 20/15 min on auth, 20/min on the chatbot.
- `helmet` security headers and an explicit CORS allowlist.
#   o r d e r - m a n a g e m e n t - a p i  
 