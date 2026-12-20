import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

const CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const PROJECT_ID = firebaseConfig.projectId;

let cachedCerts: Record<string, string> = {};
let certsExpiryMs = 0;

export interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: VerifiedUser;
    }
  }
}

async function getPublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && Object.keys(cachedCerts).length > 0 && now < certsExpiryMs) {
    return cachedCerts;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(CERTS_URL, { signal: controller.signal });
    if (!resp.ok) {
      throw new Error(`Failed to fetch Firebase public certificates (${resp.status})`);
    }
    const cacheControl = resp.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
    cachedCerts = (await resp.json()) as Record<string, string>;
    certsExpiryMs = now + Math.max(60, maxAgeSec) * 1000;
    return cachedCerts;
  } finally {
    clearTimeout(timer);
  }
}

function base64UrlDecode(str: string): Buffer {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

export async function verifyFirebaseIdToken(token: string): Promise<VerifiedUser> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT token');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: {
    iss?: string;
    aud?: string;
    exp?: number;
    iat?: number;
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };
  try {
    header = JSON.parse(base64UrlDecode(headerB64).toString('utf8'));
    payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'));
  } catch {
    throw new Error('Malformed JWT encoding');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported JWT algorithm');
  }

  let certs = await getPublicCerts(false);
  let cert = certs[header.kid];
  if (!cert) {
    // Handle Google signing-key rotation by refreshing certificates once
    certs = await getPublicCerts(true);
    cert = certs[header.kid];
  }
  if (!cert) {
    throw new Error('Signing certificate not found');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureValid = verifier.verify(cert, base64UrlDecode(sigB64));
  if (!signatureValid) {
    throw new Error('Invalid token signature');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.iss !== `https://securetoken.google.com/${PROJECT_ID}`) {
    throw new Error('Invalid token issuer');
  }
  if (payload.aud !== PROJECT_ID) {
    throw new Error('Invalid token audience');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (payload.iat && payload.iat > nowSec + 300) {
    throw new Error('Token issued-at timestamp is in the future');
  }
  if (!payload.sub || payload.sub.length > 128) {
    throw new Error('Token missing valid subject');
  }

  return {
    uid: payload.sub,
    email: payload.email || '',
    emailVerified: payload.email_verified === true,
    name: payload.name,
  };
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({ error: 'Missing bearer token.' });
    }
    const user = await verifyFirebaseIdToken(token);
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({
      error: err instanceof Error ? err.message : 'Invalid authentication token',
    });
  }
}
