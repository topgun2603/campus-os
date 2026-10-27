#!/usr/bin/env node
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';

/**
 * A stand-in for Razorpay's order API, for PAYMENTS=stub load runs.
 *
 * Why it exists: opening a payment calls the aggregator, and until S2-PAY-06
 * it did so inside the database transaction that wrote the pending row, so
 * on deadline evening every payment held a pooled connection for as long as
 * Razorpay took to answer. The call is now made between two short
 * transactions and bounded by RAZORPAY_TIMEOUT_MS; this is how a local run
 * sees what a slow aggregator still costs. With no keys the call never
 * happens - the API answers 501 before it. This answers like Razorpay, after
 * a delay you choose.
 *
 * Money cannot move: there is no aggregator behind it. It knows one route,
 * creates nothing, remembers nothing, and refuses the rest.
 *
 *   node load/razorpay-stub.mjs                      # 127.0.0.1:3399, 250ms
 *   STUB_LATENCY_MS=800 STUB_PORT=3399 node load/razorpay-stub.mjs
 *
 * Point the API at it with:
 *   RAZORPAY_BASE_URL=http://127.0.0.1:3399
 *   RAZORPAY_KEY_ID=rzp_test_loadstub
 *   RAZORPAY_KEY_SECRET=<anything>
 *   RAZORPAY_WEBHOOK_SECRET=<the WEBHOOK_SECRET given to k6>
 */

const PORT = Number(process.env.STUB_PORT ?? 3399);
// ASSUMPTION: Razorpay's order API from ap-south-1 answers in a few hundred
// milliseconds on an ordinary day. Raise it to see what a slow aggregator
// on deadline evening does to the connection pool.
const LATENCY_MS = Number(process.env.STUB_LATENCY_MS ?? 250);
const JITTER = 0.4;

let orders = 0;

const server = createServer((request, response) => {
  const reply = (status, payload) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(payload));
  };

  if (request.method !== 'POST' || request.url !== '/orders') {
    reply(404, { error: { code: 'BAD_REQUEST_ERROR', description: 'The load stub only creates orders.' } });
    return;
  }

  const chunks = [];
  request.on('data', (chunk) => chunks.push(chunk));
  request.on('end', () => {
    let order;
    try {
      order = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      reply(400, { error: { code: 'BAD_REQUEST_ERROR', description: 'Not JSON.' } });
      return;
    }
    if (!Number.isInteger(order.amount) || order.amount < 100) {
      reply(400, { error: { code: 'BAD_REQUEST_ERROR', description: 'Order amount less than minimum amount allowed' } });
      return;
    }
    // Stricter than Razorpay, on purpose: an order that does not pay the
    // school its whole amount in one Route transfer is the defect S2-PAY-05
    // fixed (ADR-0009), and a load run should fail loudly if it returns.
    const transfers = Array.isArray(order.transfers) ? order.transfers : [];
    if (transfers.length !== 1 || transfers[0].amount !== order.amount || !transfers[0].account) {
      reply(400, {
        error: {
          code: 'BAD_REQUEST_ERROR',
          description: 'Load stub: every order must carry one transfer of its whole amount to a linked account.',
        },
      });
      return;
    }

    const delay = LATENCY_MS * (1 - JITTER / 2 + Math.random() * JITTER);
    setTimeout(() => {
      orders += 1;
      reply(200, {
        id: `order_stub${randomBytes(7).toString('hex')}`,
        entity: 'order',
        amount: order.amount,
        currency: order.currency ?? 'INR',
        receipt: order.receipt,
        status: 'created',
      });
    }, delay);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  process.stdout.write(`Razorpay load stub on http://127.0.0.1:${PORT}, ~${LATENCY_MS}ms per order\n`);
});

const stop = () => {
  process.stdout.write(`\n${orders} orders answered\n`);
  server.close(() => process.exit(0));
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
