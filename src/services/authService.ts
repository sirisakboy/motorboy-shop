import { AuthUser, AccessMember, GeneralAccessType, UserRole } from '../types/auth';
import { initializeApp, getApps } from 'firebase/app';
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, User, signOut } from 'firebase/auth';

// Firebase config from JSON - properly typed with resolveJsonModule
import firebaseConfig from '../../firebase-applet-config.json';
const typedConfig = firebaseConfig as {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
};

const app = getApps().length === 0 ? initializeApp(typedConfig) : getApps()[0];
const auth = getAuth(app);
const provider = new GoogleAuthProvider();
provider.addScope('https://www.googleapis.com/auth/calendar.events');
provider.addScope('https://www.googleapis.com/auth/contacts');
// ... other necessary scopes if needed. Or just add the missing one.
// Let's add all workspace scopes to be safe.
provider.addScope('https://www.googleapis.com/auth/contacts.other.readonly');
provider.addScope('https://www.googleapis.com/auth/contacts.readonly');
provider.addScope('https://www.googleapis.com/auth/directory.readonly');
provider.addScope('https://www.googleapis.com/auth/user.addresses.read');
provider.addScope('https://www.googleapis.com/auth/user.birthday.read');
provider.addScope('https://www.googleapis.com/auth/user.emails.read');
provider.addScope('https://www.googleapis.com/auth/user.gender.read');
provider.addScope('https://www.googleapis.com/auth/user.organization.read');
provider.addScope('https://www.googleapis.com/auth/user.phonenumbers.read');

let cachedAccessToken: string | null = null;
let isSigningIn = false;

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
    email: 'sirisakkhacha@gmail.com',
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

const DEFAULT_CURRENT_USER: AuthUser = {
  id: 'user-sirisakkhacha',
  name: 'ช่างบอย (บอย อะไหล่ยนต์)',
  email: 'sirisakkhacha@gmail.com',
  picture: 'https://lh3.googleusercontent.com/a/default-user=s96-c',
  role: 'owner',
  roleTitle: 'เจ้าของร้าน (Owner)',
  isLoggedIn: true,
  lastLogin: 'วันนี้, ออนไลน์',
};

type AuthListener = (user: AuthUser | null) => void;
type MembersListener = (members: AccessMember[]) => void;
type GeneralAccessListener = (access: GeneralAccessType) => void;

class AuthService {
  private currentUser: AuthUser | null = null;
  private members: AccessMember[] = [];
  private generalAccess: GeneralAccessType = 'restricted';

  private userListeners: Set<AuthListener> = new Set();
  private membersListeners: Set<MembersListener> = new Set();
  private generalListeners: Set<GeneralAccessListener> = new Set();

  constructor() {
    this.loadState();
  }

  public async googleSignIn(): Promise<{ user: User; accessToken: string } | null> {
    try {
      isSigningIn = true;
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error('Failed to get access token');
      }
      cachedAccessToken = credential.accessToken;
      return { user: result.user, accessToken: cachedAccessToken };
    } finally {
      isSigningIn = false;
    }
  }

  public getAccessToken(): string | null {
    return cachedAccessToken;
  }

  private loadState() {
    try {
      const storedUser = localStorage.getItem(STORAGE_KEY_USER);
      if (storedUser) {
        this.currentUser = JSON.parse(storedUser);
      } else {
        // By default, signed in as shop owner for immediate smooth experience
        this.currentUser = DEFAULT_CURRENT_USER;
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
      this.currentUser = DEFAULT_CURRENT_USER;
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

  public loginWithGoogle(
    email: string = 'sirisakkhacha@gmail.com',
    name: string = 'ช่างบอย (บอย อะไหล่ยนต์)',
    role: UserRole = 'owner'
  ) {
    const isOwner = email.toLowerCase() === 'sirisakkhacha@gmail.com' || role === 'owner';
    const newUser: AuthUser = {
      id: `google-${Date.now()}`,
      name: name || email.split('@')[0],
      email,
      picture: `https://ui-avatars.com/api/?name=${encodeURIComponent(name || email)}&background=f59e0b&color=0f172a&bold=true`,
      role: isOwner ? 'owner' : role,
      roleTitle: isOwner ? 'เจ้าของร้าน (Owner)' : ROLE_LABELS[role],
      isLoggedIn: true,
      lastLogin: new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' วันนี้',
    };

    this.currentUser = newUser;
    this.saveUser(newUser);
    this.notifyUser();

    // If not in members, auto-add
    const existing = this.members.find((m) => m.email.toLowerCase() === email.toLowerCase());
    if (!existing) {
      this.addMember(email, name, newUser.role, 'person');
    }
  }

  public logout() {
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

    // Check if already exists
    const exists = this.members.find((m) => m.email.toLowerCase() === cleanEmail);
    if (exists) {
      // update role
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

    // If the updated member is current user, update current user role too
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
      alert('ไม่สามารถลบสิทธิ์เจ้าของหลักของร้านได้');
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
