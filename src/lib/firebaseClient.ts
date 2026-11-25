import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export const SHOP_OWNER_EMAIL = 'sirisakkhacha@gmail.com';
export const SHOP_DOMAIN_SUFFIX = '@boyparts.garage';

const isBrowser = typeof window !== 'undefined';

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

function ensureInitialized() {
  if (!isBrowser) return;
  if (!appInstance) {
    appInstance = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  }
  if (!authInstance && appInstance) {
    authInstance = getAuth(appInstance);
  }
  if (!dbInstance && appInstance) {
    const dbId = firebaseConfig.firestoreDatabaseId;
    dbInstance =
      dbId && dbId !== '(default)' && dbId !== 'remixed-firestore-database-id'
        ? getFirestore(appInstance, dbId)
        : getFirestore(appInstance);
  }
}

ensureInitialized();

export const firebaseApp = appInstance as FirebaseApp;
export const auth = authInstance as Auth;
export const db = dbInstance as Firestore;

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const user = authInstance?.currentUser ?? null;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid,
      email: user?.email,
      emailVerified: user?.emailVerified,
      isAnonymous: user?.isAnonymous,
      tenantId: user?.tenantId,
      providerInfo:
        user?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  if (!isBrowser || !dbInstance) return false;
  try {
    await getDocFromServer(doc(dbInstance, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (Firestore client is offline).');
      return false;
    }
    // Permission denied on synthetic /test/connection probe confirms server connectivity.
    return true;
  }
}

if (isBrowser) {
  void testFirestoreConnection();
}

export function isAuthorizedShopEmail(email?: string | null): boolean {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return false;
  return clean === SHOP_OWNER_EMAIL || clean.endsWith(SHOP_DOMAIN_SUFFIX);
}

export function getScopeIdForUser(user: User | null): string | null {
  if (!user || !user.emailVerified) return null;
  if (isAuthorizedShopEmail(user.email)) {
    return 'main';
  }
  const safeUid = user.uid.replace(/[^a-zA-Z0-9_-]/g, '');
  return safeUid ? `user_${safeUid}`.slice(0, 128) : null;
}

export async function getFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  if (!isBrowser || !authInstance?.currentUser) return null;
  try {
    return await authInstance.currentUser.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

export const BASIC_GOOGLE_PROVIDER = new GoogleAuthProvider();
BASIC_GOOGLE_PROVIDER.setCustomParameters({
  prompt: 'select_account',
  login_hint: SHOP_OWNER_EMAIL,
});

export async function signInWithBasicGoogle(): Promise<User> {
  ensureInitialized();
  if (!authInstance) {
    throw new Error('Firebase Auth ไม่พร้อมใช้งานในสภาพแวดล้อมนี้');
  }
  const result = await signInWithPopup(authInstance, BASIC_GOOGLE_PROVIDER);
  return result.user;
}

export async function signOutFromFirebase(): Promise<void> {
  if (!authInstance) return;
  await signOut(authInstance);
}
