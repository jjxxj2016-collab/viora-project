// server/imagekit-auth-server/index.js
//
// Official ImageKit "Authentication Endpoint" for the Viora app.
// -----------------------------------------------------------------------
// This server is the ONLY place that ever touches the ImageKit Private
// Key. It never reaches the Flutter client. The Flutter app only talks
// to this endpoint (see lib/services/imagekit_service.dart) to obtain a
// short-lived signed token/expire/signature triple, then uploads the
// image directly to ImageKit's public upload API.
//
// Security model:
//   - Every request MUST include a valid Firebase ID token
//     (Authorization: Bearer <idToken>), verified via firebase-admin.
//     Anonymous/unauthenticated callers never receive a signature.
//   - The ImageKit Private Key lives only in process.env (never committed,
//     never logged, never returned to the client).
//   - CORS is restricted to a configurable allow-list.
//   - Basic per-IP rate limiting protects against abuse/DoS.
//
// Deploy this exactly like the existing Agora token server referenced in
// lib/services/token_service.dart (tokenServerBaseUrl) — e.g. Render,
// Cloud Run, Fly.io, or any Node host. After deploying, put this server's
// public URL into ImageKitService.authEndpointUrl.

'use strict';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const admin = require('firebase-admin');
const ImageKit = require('imagekit');

// ---------------------------------------------------------------------
// Required environment variables (set these on your hosting provider —
// never hard-code them and never commit a .env file with real values):
//
//   IMAGEKIT_PUBLIC_KEY        Public key from ImageKit dashboard
//   IMAGEKIT_PRIVATE_KEY       Private key from ImageKit dashboard (SECRET)
//   IMAGEKIT_URL_ENDPOINT      e.g. https://ik.imagekit.io/kk2a47tza
//   FIREBASE_SERVICE_ACCOUNT   Full Firebase service-account JSON (as a
//                              single-line string) for firebase-admin
//   ALLOWED_ORIGINS            Comma-separated list of allowed origins
//                              (optional — mobile apps typically send no
//                              Origin header; this mainly protects any
//                              future web client)
//   PORT                       Provided automatically by most hosts
// ---------------------------------------------------------------------

const REQUIRED_ENV = [
  'IMAGEKIT_PUBLIC_KEY',
  'IMAGEKIT_PRIVATE_KEY',
  'IMAGEKIT_URL_ENDPOINT',
  'FIREBASE_SERVICE_ACCOUNT',
];

for (const key of REQUIRED_ENV) {
  if (!process.env[key]) {
    // Fail fast at boot instead of silently issuing broken signatures.
    // eslint-disable-next-line no-console
    console.error(`[imagekit-auth-server] Missing required env var: ${key}`);
    process.exit(1);
  }
}

// ---------------------------------------------------------------------
// Firebase Admin init (used only to verify caller identity — no other
// Firebase product is touched by this server).
// ---------------------------------------------------------------------
let serviceAccount;
try {
  serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
} catch (err) {
  // eslint-disable-next-line no-console
  console.error('[imagekit-auth-server] FIREBASE_SERVICE_ACCOUNT is not valid JSON:', err);
  process.exit(1);
}

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

// ---------------------------------------------------------------------
// ImageKit SDK — generates token/expire/signature using the official
// algorithm. The Private Key never leaves this process.
// ---------------------------------------------------------------------
const imagekit = new ImageKit({
  publicKey: process.env.IMAGEKIT_PUBLIC_KEY,
  privateKey: process.env.IMAGEKIT_PRIVATE_KEY,
  urlEndpoint: process.env.IMAGEKIT_URL_ENDPOINT,
});

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(express.json());

// ---------------------------------------------------------------------
// CORS — allow-list driven; mobile (non-browser) requests have no Origin
// header and are allowed through automatically.
// ---------------------------------------------------------------------
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Origin not allowed'));
      }
    },
    methods: ['GET'],
  }),
);

// ---------------------------------------------------------------------
// Minimal in-memory sliding-window rate limiter (per uid).
// For multi-instance deployments, swap this for a shared store (e.g.
// Redis); a single small Node service on Render/Fly does not need one.
// ---------------------------------------------------------------------
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const requestLog = new Map(); // uid -> number[] timestamps

function isRateLimited(uid) {
  const now = Date.now();
  const timestamps = (requestLog.get(uid) || []).filter(
    (t) => now - t < RATE_LIMIT_WINDOW_MS,
  );
  timestamps.push(now);
  requestLog.set(uid, timestamps);
  return timestamps.length > RATE_LIMIT_MAX_REQUESTS;
}

// Periodically clear stale entries so the map doesn't grow unbounded.
setInterval(() => {
  const now = Date.now();
  for (const [uid, timestamps] of requestLog.entries()) {
    const fresh = timestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
    if (fresh.length === 0) {
      requestLog.delete(uid);
    } else {
      requestLog.set(uid, fresh);
    }
  }
}, RATE_LIMIT_WINDOW_MS).unref();

// ---------------------------------------------------------------------
// Auth middleware — verifies the Firebase ID token sent by the Flutter
// app. Requests without a valid, non-expired token are rejected.
// ---------------------------------------------------------------------
async function requireFirebaseUser(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const match = header.match(/^Bearer (.+)$/);
    if (!match) {
      return res.status(401).json({ error: 'Missing bearer token' });
    }

    const decoded = await admin.auth().verifyIdToken(match[1]);
    req.uid = decoded.uid;
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// ---------------------------------------------------------------------
// GET /imagekit-auth
// Returns { token, expire, signature } for the authenticated caller.
// This mirrors ImageKit's official "Authentication Endpoint" contract
// exactly (see ImageKit client-side upload docs).
// ---------------------------------------------------------------------
app.get('/imagekit-auth', requireFirebaseUser, (req, res) => {
  if (isRateLimited(req.uid)) {
    return res.status(429).json({ error: 'Too many requests' });
  }

  try {
    const authParams = imagekit.getAuthenticationParameters();
    return res.status(200).json(authParams);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[imagekit-auth-server] Failed to generate auth params:', err);
    return res.status(500).json({ error: 'Failed to generate authentication parameters' });
  }
});

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

// Fallback 404
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Centralized error handler (e.g. CORS rejection)
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  res.status(403).json({ error: err.message || 'Forbidden' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`[imagekit-auth-server] Listening on port ${PORT}`);
});
