import fs from 'fs';
import path from 'path';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import type { Request, Response, NextFunction } from 'express';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

const BOOTSTRAPPED_ADMIN_EMAILS = new Set([
  'baleshmelavanki49@gmail.com',
  'baleshm28@gmail.com',
]);

let cachedConfig: FirebaseAppletConfig | null = null;
export function getFirebaseConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;
  cachedConfig = raw;
  return raw;
}

function getAdminAuth() {
  const cfg = getFirebaseConfig();
  const app = getApps().length ? getApp() : initializeApp({ projectId: cfg.projectId });
  return getAuth(app);
}

export function getFirestoreRestBase(): string {
  const cfg = getFirebaseConfig();
  const dbId = cfg.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents`;
}

// --- Firestore REST value decoder ---
type FirestoreValue = {
  stringValue?: string;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  nullValue?: null;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
};

export interface FirestoreRecipeRecord {
  id: string;
  recipeName: string;
  category: string;
  variety: string;
  description: string;
  imageUrl: string;
  ingredients: string[];
  prepTime: string;
  cookTime: string;
  servings: string;
  instructions: string[];
  cookingTips: string[];
  published: boolean;
  isTrending: boolean;
  trendingOrder: number;
  indexingStatus: 'pending' | 'indexed' | 'removed' | 'error' | 'not_configured';
  indexingError: string;
  lastIndexedAt: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface FirestoreCategoryRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  varieties: string[];
  createdAt: string;
  updatedAt: string;
}

function decodeValue(val: FirestoreValue | undefined): unknown {
  if (!val) return undefined;
  if (val.stringValue !== undefined) return val.stringValue;
  if (val.booleanValue !== undefined) return val.booleanValue;
  if (val.integerValue !== undefined) return Number(val.integerValue);
  if (val.doubleValue !== undefined) return val.doubleValue;
  if (val.timestampValue !== undefined) return val.timestampValue;
  if (val.nullValue !== undefined) return null;
  if (val.arrayValue) {
    return (val.arrayValue.values || []).map((v) => decodeValue(v));
  }
  if (val.mapValue) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = decodeValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeDoc(doc: { name: string; fields?: Record<string, FirestoreValue> }): Record<string, unknown> {
  const parts = doc.name.split('/');
  const id = parts[parts.length - 1] || '';
  const data: Record<string, unknown> = { id };
  for (const [k, v] of Object.entries(doc.fields || {})) {
    data[k] = decodeValue(v);
  }
  return data;
}

function toStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => String(x || '').trim()).filter(Boolean);
}

function mapRecipeDoc(raw: Record<string, unknown>): FirestoreRecipeRecord {
  const status = String(raw.indexingStatus || 'pending');
  const validStatus = ['pending', 'indexed', 'removed', 'error', 'not_configured'].includes(status)
    ? (status as FirestoreRecipeRecord['indexingStatus'])
    : 'pending';
  return {
    id: String(raw.id || ''),
    recipeName: String(raw.recipeName || ''),
    category: String(raw.category || ''),
    variety: String(raw.variety || ''),
    description: String(raw.description || ''),
    imageUrl: typeof raw.imageUrl === 'string' ? raw.imageUrl.trim() : '',
    ingredients: toStringArray(raw.ingredients),
    prepTime: String(raw.prepTime || ''),
    cookTime: String(raw.cookTime || ''),
    servings: String(raw.servings || ''),
    instructions: toStringArray(raw.instructions),
    cookingTips: toStringArray(raw.cookingTips),
    published: Boolean(raw.published),
    isTrending: Boolean(raw.isTrending),
    trendingOrder: typeof raw.trendingOrder === 'number' && Number.isFinite(raw.trendingOrder)
      ? Math.max(0, Math.floor(raw.trendingOrder))
      : 0,
    indexingStatus: validStatus,
    indexingError: String(raw.indexingError || ''),
    lastIndexedAt: String(raw.lastIndexedAt || ''),
    createdBy: String(raw.createdBy || ''),
    updatedBy: String(raw.updatedBy || ''),
    createdAt: String(raw.createdAt || ''),
    updatedAt: String(raw.updatedAt || ''),
  };
}

function encodeValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((v) => encodeValue(v)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      fields[k] = encodeValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export async function runPublishedRecipesQuery(idToken?: string): Promise<FirestoreRecipeRecord[]> {
  const base = getFirestoreRestBase();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;

  const res = await fetch(`${base}:runQuery`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'recipes' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'published' },
            op: 'EQUAL',
            value: { booleanValue: true },
          },
        },
        limit: 500,
      },
    }),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`FIRESTORE_QUERY_FAILED_${res.status}:${txt.slice(0, 200)}`);
  }

  const rows = (await res.json()) as Array<{ document?: { name: string; fields?: Record<string, FirestoreValue> } }>;
  return rows
    .filter((r) => Boolean(r.document))
    .map((r) => mapRecipeDoc(decodeDoc(r.document!)));
}

export async function getRecipeByIdRest(
  recipeId: string,
  idToken?: string
): Promise<FirestoreRecipeRecord | null> {
  const cleanId = recipeId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) return null;
  const base = getFirestoreRestBase();
  const headers: Record<string, string> = {};
  if (idToken) headers.Authorization = `Bearer ${idToken}`;

  const res = await fetch(`${base}/recipes/${encodeURIComponent(cleanId)}`, { headers });
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`FIRESTORE_GET_FAILED_${res.status}:${txt.slice(0, 200)}`);
  }
  const doc = (await res.json()) as { name: string; fields?: Record<string, FirestoreValue> };
  return mapRecipeDoc(decodeDoc(doc));
}

export async function patchRecipeIndexStatusRest(
  recipeId: string,
  idToken: string,
  updatedByUid: string,
  status: FirestoreRecipeRecord['indexingStatus'],
  indexingError: string,
  lastIndexedAt: string
): Promise<void> {
  const cleanId = recipeId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) return;
  const cfg = getFirebaseConfig();
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const docPath = `projects/${cfg.projectId}/databases/${dbId}/documents/recipes/${cleanId}`;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents:commit`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docPath,
            fields: {
              indexingStatus: encodeValue(status),
              indexingError: encodeValue(indexingError.slice(0, 400)),
              lastIndexedAt: encodeValue(lastIndexedAt.slice(0, 40)),
              updatedBy: encodeValue(updatedByUid),
            },
          },
          updateMask: {
            fieldPaths: ['indexingStatus', 'indexingError', 'lastIndexedAt', 'updatedBy'],
          },
          updateTransforms: [
            {
              fieldPath: 'updatedAt',
              setToServerValue: 'REQUEST_TIME',
            },
          ],
        },
      ],
    }),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    console.error('[patchRecipeIndexStatusRest] failed:', res.status, txt.slice(0, 300));
  }
}

export async function listAllRecipesAdminRest(idToken: string): Promise<FirestoreRecipeRecord[]> {
  const base = getFirestoreRestBase();
  const res = await fetch(`${base}:runQuery`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'recipes' }],
        limit: 500,
      },
    }),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`FIRESTORE_ADMIN_LIST_FAILED_${res.status}:${txt.slice(0, 200)}`);
  }

  const rows = (await res.json()) as Array<{ document?: { name: string; fields?: Record<string, FirestoreValue> } }>;
  return rows
    .filter((r) => Boolean(r.document))
    .map((r) => mapRecipeDoc(decodeDoc(r.document!)));
}

export async function listAllCategoriesRest(idToken?: string): Promise<FirestoreCategoryRecord[]> {
  const base = getFirestoreRestBase();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  const res = await fetch(`${base}:runQuery`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'categories' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'name' },
            op: 'GREATER_THAN_OR_EQUAL',
            value: { stringValue: '' },
          },
        },
        limit: 200,
      },
    }),
  });
  if (!res.ok) return [];
  const rows = (await res.json()) as Array<{ document?: { name: string; fields?: Record<string, FirestoreValue> } }>;
  return rows
    .filter((r) => Boolean(r.document))
    .map((r) => {
      const d = decodeDoc(r.document!);
      return {
        id: String(d.id || ''),
        name: String(d.name || ''),
        slug: String(d.slug || ''),
        description: String(d.description || ''),
        varieties: toStringArray(d.varieties),
        createdAt: String(d.createdAt || ''),
        updatedAt: String(d.updatedAt || ''),
      };
    });
}

// --- Server-Side Firebase ID Token Verification & Role Enforcement ---
export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

export async function verifyCallerToken(token: string): Promise<DecodedIdToken> {
  return getAdminAuth().verifyIdToken(token);
}

export function isBootstrappedAdminEmail(email: string | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  const envAdmin = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  return BOOTSTRAPPED_ADMIN_EMAILS.has(normalized) || (Boolean(envAdmin) && normalized === envAdmin);
}

export async function checkIsAdminUser(decoded: DecodedIdToken, idToken: string): Promise<boolean> {
  if (!decoded.email_verified) return false;
  if (isBootstrappedAdminEmail(decoded.email)) return true;

  // Verify membership in /admins/{uid} using the caller's own verified ID token
  const base = getFirestoreRestBase();
  const res = await fetch(`${base}/admins/${encodeURIComponent(decoded.uid)}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  return res.ok;
}

export interface AuthenticatedAdminRequest extends Request {
  adminUser?: DecodedIdToken;
  adminIdToken?: string;
}

export async function requireAdmin(
  req: AuthenticatedAdminRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in as an administrator.' });
    return;
  }

  try {
    const decoded = await verifyCallerToken(token);
    const ok = await checkIsAdminUser(decoded, token);
    if (!ok) {
      res.status(403).json({ error: 'Admin access required. This account does not have administrator permissions.' });
      return;
    }
    req.adminUser = decoded;
    req.adminIdToken = token;
    next();
  } catch (err) {
    console.error('[requireAdmin] Auth verification failed:', err instanceof Error ? err.message : err);
    res.status(401).json({ error: 'Invalid or expired authentication session. Please sign in again.' });
  }
}
