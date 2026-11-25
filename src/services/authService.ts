import { AuthUser, AccessMember, GeneralAccessType, UserRole } from '../types/auth';
import { signInWithPopup, GoogleAuthProvider, onAuthStateChanged, User } from 'firebase/auth';
import {
  auth,
  getFirebaseIdToken,
  isAuthorizedShopEmail,
  signInWithBasicGoogle,
  signOutFromFirebase,
  SHOP_OWNER_EMAIL,
} from '../lib/firebaseClient';

const calendarProvider = new GoogleAuthProvider();
calendarProvider.addScope('https://www.googleapis.com/auth/calendar.events');
calendarProvider.addScope('https://www.googleapis.com/auth/contacts');
calendarProvider.addScope('https://www.googleapis.com/auth/contacts.other.readonly');
calendarProvider.addScope('https://www.googleapis.com/auth/contacts.readonly');
calendarProvider.addScope('https://www.googleapis.com/auth/directory.readonly');
calendarProvider.addScope('https://www.googleapis.com/auth/user.addresses.read');
calendarProvider.addScope('https://www.googleapis.com/auth/user.birthday.read');
calendarProvider.addScope('https://www.googleapis.com/auth/user.emails.read');
calendarProvider.addScope('https://www.googleapis.com/auth/user.gender.read');
calendarProvider.addScope('https://www.googleapis.com/auth/user.organization.read');
calendarProvider.addScope('https://www.googleapis.com/auth/user.phonenumbers.read');

let cachedAccessToken: string | null = null;

const STORAGE_KEY_USER = 'motorboy:auth_user';
const STORAGE_KEY_MEMBERS = 'motorboy:access_members';
const STORAGE_KEY_GENERAL = 'motorboy:general_access';

export const ROLE_LABELS: Record<UserRole, string> = {
  owner: 'เจ้าของ (Owner)',
  manager: 'ผู้จัดการ (Manager / Editor)',
  mechanic: 'ช่างซ่อม (Mechanic / Contributor)',
  cashier: 'แคชเชียร์/การเงิน (Cashier / Viewer)',
};

const DEFAULT_MEMBERS: AccessMember[] = [
  {
    id: 'mem-owner-1',
    name: 'ช่างบอย (บอย อะไหล่ยนต์)',
    email: SHOP_OWNER_EMAIL,
    picture: 'https://lh3.googleusercontent.com/a/default-user=s96-c',
    type: 'person',
    role: 'owner',
    roleTitle: 'เจ้าของ (Owner)',
    addedAt: '1 ม.ค. 2026',
    isOwner: true,
  },
  {
    id: 'mem-group-mech',
    name: 'ทีมช่างซ่อมบอย อะไหล่ยนต์ (Mechanics)',
    email: 'mechanics@boyparts.garage',
    picture: '',
    type: 'group',
    role: 'mechanic',
    roleTitle: 'ช่างซ่อม (Mechanic / Contributor)',
    addedAt: '15 ม.ค. 2026',
  },
  {
    id: 'mem-group-cashier',
    name: 'ฝ่ายอะไหล่ & แคชเชียร์หน้าร้าน',
    email: 'cashier@boyparts.garage',
    picture: '',
    type: 'group',
    role: 'cashier',
    roleTitle: 'แคชเชียร์/การเงิน (Cashier / Viewer)',
    addedAt: '1 ก.พ. 2026',
  },
];

// โปรไฟล์ช่างประจำเครื่อง (Local-only — ยังไม่ยืนยัน Firebase Auth จึงซิงค์ข้ามเครื่องเฉพาะเมื่อล็อกอิน Google จริง)
const DEFAULT_LOCAL_OPERATOR: AuthUser = {
  id: 'local-operator',
  name: 'ช่างบอย (บอย อะไหล่ยนต์)',
  email: SHOP_OWNER_EMAIL,
  picture: 'https://lh3.googleusercontent.com/a/default-user=s96-c',
  role: 'owner',
  roleTitle: 'เจ้าของร้าน (Owner · ในเครื่อง)',
  isLoggedIn: false,
  isFirebaseVerified: false,
  lastLogin: 'โหมดใช้งานในเครื่อง',
};

type AuthListener = (user: AuthUser | null) => void;
type MembersListener = (members: AccessMember[]) => void;
type GeneralAccessListener = (access: GeneralAccessType) => void;

class AuthService {
  private currentUser: AuthUser | null = null;
  private firebaseUser: User | null = null;
  private members: AccessMember[] = [];
  private generalAccess: GeneralAccessType = 'restricted';

  private userListeners: Set<AuthListener> = new Set();
  private membersListeners: Set<MembersListener> = new Set();
  private generalListeners: Set<GeneralAccessListener> = new Set();

  constructor() {
    this.loadState();
    this.initFirebaseAuthListener();
  }

  private initFirebaseAuthListener() {
    if (typeof window === 'undefined' || !auth) return;
    onAuthStateChanged(auth, (fbUser) => {
      this.firebaseUser = fbUser;
      if (fbUser) {
        const email = (fbUser.email || '').trim().toLowerCase();
        const memberMatch = this.members.find((m) => m.email.toLowerCase() === email);
        const isOwner = email === SHOP_OWNER_EMAIL;
        const resolvedRole: UserRole = isOwner ? 'owner' : memberMatch?.role || 'mechanic';
        const verifiedUser: AuthUser = {
          id: fbUser.uid,
          uid: fbUser.uid,
          name: fbUser.displayName || memberMatch?.name || email.split('@')[0] || 'ผู้ใช้งาน Google',
          email: fbUser.email || SHOP_OWNER_EMAIL,
          picture: fbUser.photoURL || undefined,
          role: resolvedRole,
          roleTitle: isOwner ? 'เจ้าของร้าน (Owner)' : ROLE_LABELS[resolvedRole],
          isLoggedIn: true,
          isFirebaseVerified: Boolean(fbUser.emailVerified),
          lastLogin:
            new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' · ยืนยัน Google แล้ว',
        };
        this.currentUser = verifiedUser;
        this.saveUser(verifiedUser);
        this.notifyUser();
      } else if (this.currentUser?.isFirebaseVerified) {
        // Real Firebase session signed out -> fall back cleanly to local unverified state
        cachedAccessToken = null;
        this.currentUser = {
          ...DEFAULT_LOCAL_OPERATOR,
          isLoggedIn: false,
          isFirebaseVerified: false,
        };
        this.saveUser(this.currentUser);
        this.notifyUser();
      }
    });
  }

  /**
   * Sign in via real Firebase Auth (Google Sign-In) for multi-device Cloud Sync
   */
  public async signInWithGoogleCloud(): Promise<AuthUser> {
    const fbUser = await signInWithBasicGoogle();
    const email = (fbUser.email || '').trim().toLowerCase();
    const memberMatch = this.members.find((m) => m.email.toLowerCase() === email);
    const isOwner = email === SHOP_OWNER_EMAIL;
    const resolvedRole: UserRole = isOwner ? 'owner' : memberMatch?.role || 'mechanic';
    const verifiedUser: AuthUser = {
      id: fbUser.uid,
      uid: fbUser.uid,
      name: fbUser.displayName || memberMatch?.name || email.split('@')[0] || 'ผู้ใช้งาน Google',
      email: fbUser.email || SHOP_OWNER_EMAIL,
      picture: fbUser.photoURL || undefined,
      role: resolvedRole,
      roleTitle: isOwner ? 'เจ้าของร้าน (Owner)' : ROLE_LABELS[resolvedRole],
      isLoggedIn: true,
      isFirebaseVerified: Boolean(fbUser.emailVerified),
      lastLogin:
        new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' · ยืนยัน Google แล้ว',
    };
    this.firebaseUser = fbUser;
    this.currentUser = verifiedUser;
    this.saveUser(verifiedUser);
    this.notifyUser();

    if (fbUser.email && !memberMatch && isAuthorizedShopEmail(fbUser.email)) {
      this.addMember(fbUser.email, verifiedUser.name, resolvedRole, 'person');
    }
    return verifiedUser;
  }

  /**
   * Sign in with Google Workspace scopes (Calendar / Contacts)
   */
  public async googleSignIn(): Promise<{ user: User; accessToken: string } | null> {
    if (!auth) {
      throw new Error('Firebase Auth ไม่พร้อมใช้งานในสภาพแวดล้อมนี้');
    }
    const result = await signInWithPopup(auth, calendarProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to get access token');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  }

  public getAccessToken(): string | null {
    return cachedAccessToken;
  }

  public isFirebaseVerified(): boolean {
    return Boolean(this.firebaseUser && this.firebaseUser.emailVerified);
  }

  public async getIdToken(forceRefresh = false): Promise<string | null> {
    return getFirebaseIdToken(forceRefresh);
  }

  private loadState() {
    try {
      const storedUser = localStorage.getItem(STORAGE_KEY_USER);
      if (storedUser) {
        const parsed = JSON.parse(storedUser) as AuthUser;
        // Never trust persisted isFirebaseVerified from localStorage — wait for onAuthStateChanged
        this.currentUser = {
          ...parsed,
          isFirebaseVerified: false,
          isLoggedIn: false,
        };
      } else {
        this.currentUser = DEFAULT_LOCAL_OPERATOR;
        this.saveUser(this.currentUser);
      }

      const storedMembers = localStorage.getItem(STORAGE_KEY_MEMBERS);
      if (storedMembers) {
        this.members = JSON.parse(storedMembers);
      } else {
        this.members = DEFAULT_MEMBERS;
        this.saveMembers(this.members);
      }

      const storedGeneral = localStorage.getItem(STORAGE_KEY_GENERAL);
      if (storedGeneral === 'domain' || storedGeneral === 'restricted') {
        this.generalAccess = storedGeneral;
      } else {
        this.generalAccess = 'restricted';
      }
    } catch (e) {
      console.warn('AuthService loadState error:', e);
      this.currentUser = DEFAULT_LOCAL_OPERATOR;
      this.members = DEFAULT_MEMBERS;
    }
  }

  private saveUser(user: AuthUser | null) {
    try {
      if (user) {
        localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(user));
      } else {
        localStorage.removeItem(STORAGE_KEY_USER);
      }
    } catch (e) {
      console.warn('saveUser error:', e);
    }
  }

  private saveMembers(members: AccessMember[]) {
    try {
      localStorage.setItem(STORAGE_KEY_MEMBERS, JSON.stringify(members));
    } catch (e) {
      console.warn('saveMembers error:', e);
    }
  }

  private saveGeneralAccess(access: GeneralAccessType) {
    try {
      localStorage.setItem(STORAGE_KEY_GENERAL, access);
    } catch (e) {
      console.warn('saveGeneralAccess error:', e);
    }
  }

  public getCurrentUser(): AuthUser | null {
    return this.currentUser;
  }

  public getMembers(): AccessMember[] {
    return [...this.members];
  }

  public getGeneralAccess(): GeneralAccessType {
    return this.generalAccess;
  }

  public subscribeUser(listener: AuthListener): () => void {
    this.userListeners.add(listener);
    listener(this.currentUser);
    return () => this.userListeners.delete(listener);
  }

  public subscribeMembers(listener: MembersListener): () => void {
    this.membersListeners.add(listener);
    listener(this.members);
    return () => this.membersListeners.delete(listener);
  }

  public subscribeGeneralAccess(listener: GeneralAccessListener): () => void {
    this.generalListeners.add(listener);
    listener(this.generalAccess);
    return () => this.generalListeners.delete(listener);
  }

  private notifyUser() {
    this.userListeners.forEach((l) => l(this.currentUser));
  }

  private notifyMembers() {
    this.membersListeners.forEach((l) => l([...this.members]));
  }

  private notifyGeneral() {
    this.generalListeners.forEach((l) => l(this.generalAccess));
  }

  /**
   * สลับโปรไฟล์ผู้ใช้งานภายในเครื่อง (สำหรับตั้งชื่อบนบิล/หัวกระดาษ — ไม่ใช่การยืนยันสิทธิ์ Cloud)
   */
  public loginWithGoogle(
    email: string = SHOP_OWNER_EMAIL,
    name: string = 'ช่างบอย (บอย อะไหล่ยนต์)',
    role: UserRole = 'owner'
  ) {
    const isOwner = email.toLowerCase() === SHOP_OWNER_EMAIL || role === 'owner';
    const newUser: AuthUser = {
      id: `local-${Date.now()}`,
      name: name || email.split('@')[0],
      email,
      picture: `https://ui-avatars.com/api/?name=${encodeURIComponent(name || email)}&background=f59e0b&color=0f172a&bold=true`,
      role: isOwner ? 'owner' : role,
      roleTitle: `${isOwner ? 'เจ้าของร้าน (Owner)' : ROLE_LABELS[role]} · เฉพาะเครื่องนี้`,
      isLoggedIn: false,
      isFirebaseVerified: false,
      lastLogin: 'โปรไฟล์ในเครื่อง (ยังไม่ซิงค์บัญชี Google)',
    };

    this.currentUser = newUser;
    this.saveUser(newUser);
    this.notifyUser();

    const existing = this.members.find((m) => m.email.toLowerCase() === email.toLowerCase());
    if (!existing) {
      this.addMember(email, name, newUser.role, 'person');
    }
  }

  public async logout() {
    cachedAccessToken = null;
    this.firebaseUser = null;
    try {
      await signOutFromFirebase();
    } catch (err) {
      console.warn('Firebase signOut error:', err);
    }
    this.currentUser = null;
    this.saveUser(null);
    this.notifyUser();
  }

  public addMember(
    email: string,
    name: string,
    role: UserRole,
    type: 'person' | 'group' = 'person'
  ): boolean {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) return false;

    const exists = this.members.find((m) => m.email.toLowerCase() === cleanEmail);
    if (exists) {
      return this.updateMemberRole(exists.id, role);
    }

    const newMember: AccessMember = {
      id: `mem-${Date.now()}`,
      name: name.trim() || cleanEmail.split('@')[0],
      email: cleanEmail,
      picture:
        type === 'person'
          ? `https://ui-avatars.com/api/?name=${encodeURIComponent(name || cleanEmail)}&background=3b82f6&color=ffffff`
          : '',
      type,
      role,
      roleTitle: ROLE_LABELS[role],
      addedAt: new Date().toLocaleDateString('th-TH', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
      isOwner: role === 'owner',
    };

    this.members = [newMember, ...this.members];
    this.saveMembers(this.members);
    this.notifyMembers();
    return true;
  }

  public updateMemberRole(id: string, newRole: UserRole): boolean {
    this.members = this.members.map((m) => {
      if (m.id === id) {
        return {
          ...m,
          role: newRole,
          roleTitle: ROLE_LABELS[newRole],
          isOwner: newRole === 'owner',
        };
      }
      return m;
    });

    if (this.currentUser && this.members.some((m) => m.id === id && m.email === this.currentUser?.email)) {
      this.currentUser = {
        ...this.currentUser,
        role: newRole,
        roleTitle: ROLE_LABELS[newRole],
      };
      this.saveUser(this.currentUser);
      this.notifyUser();
    }

    this.saveMembers(this.members);
    this.notifyMembers();
    return true;
  }

  public removeMember(id: string): boolean {
    const target = this.members.find((m) => m.id === id);
    if (!target) return false;
    if (target.isOwner && this.members.filter((m) => m.isOwner).length <= 1) {
      return false;
    }

    this.members = this.members.filter((m) => m.id !== id);
    this.saveMembers(this.members);
    this.notifyMembers();
    return true;
  }

  public setGeneralAccess(access: GeneralAccessType) {
    this.generalAccess = access;
    this.saveGeneralAccess(access);
    this.notifyGeneral();
  }
}

export const authService = new AuthService();
export const getAccessToken = () => authService.getAccessToken();
export const signInWithGoogleCalendar = () => authService.googleSignIn();
