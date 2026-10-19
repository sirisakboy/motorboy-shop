export type UserRole = 'owner' | 'manager' | 'mechanic' | 'cashier';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  picture?: string;
  role: UserRole;
  roleTitle: string;
  isLoggedIn: boolean;
  lastLogin: string;
}

export interface AccessMember {
  id: string;
  name: string;
  email: string;
  picture?: string;
  type: 'person' | 'group';
  role: UserRole;
  roleTitle: string;
  addedAt: string;
  isOwner?: boolean;
}

export type GeneralAccessType = 'restricted' | 'domain';
