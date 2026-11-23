import { getAccessToken } from './googleAuthService';

export interface GoogleContactPerson {
  resourceName: string;
  etag?: string;
  names?: Array<{
    displayName?: string;
    familyName?: string;
    givenName?: string;
  }>;
  phoneNumbers?: Array<{
    value?: string;
    type?: string;
    canonicalForm?: string;
  }>;
  emailAddresses?: Array<{
    value?: string;
    type?: string;
  }>;
  organizations?: Array<{
    name?: string;
    title?: string;
  }>;
  biographies?: Array<{
    value?: string;
  }>;
  photos?: Array<{
    url?: string;
  }>;
  addresses?: Array<{
    formattedValue?: string;
    type?: string;
  }>;
  userDefined?: Array<{
    key?: string;
    value?: string;
  }>;
}

export interface GarageCustomerPayload {
  name: string;
  phone?: string;
  email?: string;
  licensePlate?: string;
  bikeModel?: string;
  notes?: string;
}

const CONTACTS_CACHE_TTL_MS = 3 * 60_000; // 3 นาที ลดการเรียก Google People API ซ้ำ
const PERSON_FIELDS = 'names,phoneNumbers,emailAddresses,organizations,biographies,photos,userDefined';

class GoogleContactsService {
  private listCache: { at: number; pageSize: number; data: { connections: GoogleContactPerson[]; totalPeople: number; nextPageToken?: string } } | null = null;
  private searchCache = new Map<string, { at: number; data: GoogleContactPerson[] }>();

  public invalidateCache(): void {
    this.listCache = null;
    this.searchCache.clear();
  }

  private async getAuthHeader(): Promise<HeadersInit> {
    const token = await getAccessToken();
    if (!token) {
      throw new Error('กรุณาเข้าสู่ระบบ Google Contacts ก่อนดำเนินการ');
    }
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }

  /**
   * List contacts from the user's Google account (cached 3m unless forceRefresh=true)
   */
  public async listContacts(
    pageSize = 60,
    forceRefresh = false
  ): Promise<{
    connections: GoogleContactPerson[];
    totalPeople: number;
    nextPageToken?: string;
  }> {
    if (
      !forceRefresh &&
      this.listCache &&
      this.listCache.pageSize === pageSize &&
      Date.now() - this.listCache.at < CONTACTS_CACHE_TTL_MS
    ) {
      return this.listCache.data;
    }

    const headers = await this.getAuthHeader();
    const url = new URL('https://people.googleapis.com/v1/people/me/connections');
    url.searchParams.set('pageSize', String(pageSize));
    url.searchParams.set('personFields', PERSON_FIELDS);
    url.searchParams.set('sortOrder', 'LAST_MODIFIED_DESCENDING');

    const res = await fetch(url.toString(), {
      method: 'GET',
      headers,
    });

    if (!res.ok) {
      if (res.status === 429) {
        if (this.listCache) return this.listCache.data;
        throw new Error('เรียก Google Contacts ถี่เกินโควต้าฟรีชั่วคราว กรุณารอสักครู่แล้วลองใหม่');
      }
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error?.message || `ดึงข้อมูล Contacts ล้มเหลว (HTTP ${res.status})`);
    }

    const data = await res.json();
    const out = {
      connections: data.connections || [],
      totalPeople: data.totalPeople || (data.connections ? data.connections.length : 0),
      nextPageToken: data.nextPageToken,
    };
    this.listCache = { at: Date.now(), pageSize, data: out };
    return out;
  }

  /**
   * Search contacts by keyword (cached 3m per query)
   */
  public async searchContacts(query: string, pageSize = 30): Promise<GoogleContactPerson[]> {
    const clean = query.trim();
    if (!clean) return [];
    const cacheKey = `${clean.toLowerCase()}:${pageSize}`;
    const hit = this.searchCache.get(cacheKey);
    if (hit && Date.now() - hit.at < CONTACTS_CACHE_TTL_MS) {
      return hit.data;
    }

    const headers = await this.getAuthHeader();
    const url = new URL('https://people.googleapis.com/v1/people:searchContacts');
    url.searchParams.set('query', clean);
    url.searchParams.set('pageSize', String(pageSize));
    url.searchParams.set('readMask', PERSON_FIELDS);

    const res = await fetch(url.toString(), {
      method: 'GET',
      headers,
    });

    if (!res.ok) {
      if (res.status === 429) {
        throw new Error('ค้นหา Contacts ถี่เกินโควต้าฟรีชั่วคราว กรุณารอสักครู่');
      }
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error?.message || `ค้นหา Contacts ล้มเหลว (HTTP ${res.status})`);
    }

    const data = await res.json();
    const results = (data.results || []).map((r: any) => r.person).filter(Boolean);
    if (this.searchCache.size > 30) this.searchCache.clear();
    this.searchCache.set(cacheKey, { at: Date.now(), data: results });
    return results;
  }

  /**
   * Create a new contact in Google Contacts
   */
  public async createContact(payload: GarageCustomerPayload): Promise<GoogleContactPerson> {
    const headers = await this.getAuthHeader();

    const noteLines: string[] = [];
    if (payload.licensePlate) noteLines.push(`ทะเบียน: ${payload.licensePlate}`);
    if (payload.bikeModel) noteLines.push(`รุ่นรถ: ${payload.bikeModel}`);
    if (payload.notes) noteLines.push(`หมายเหตุ: ${payload.notes}`);
    noteLines.push('ลูกค้าจากระบบ: บอย อะไหล่ยนต์ (MotorBoy)');

    const body: any = {
      names: [
        {
          givenName: payload.name.trim(),
        },
      ],
      organizations: [
        {
          name: 'บอย อะไหล่ยนต์',
          title: payload.bikeModel ? `ลูกค้า (${payload.bikeModel})` : 'ลูกค้าประจำ',
        },
      ],
    };

    if (payload.phone?.trim()) {
      body.phoneNumbers = [
        {
          value: payload.phone.trim(),
          type: 'mobile',
        },
      ];
    }

    if (payload.email?.trim()) {
      body.emailAddresses = [
        {
          value: payload.email.trim(),
          type: 'work',
        },
      ];
    }

    if (noteLines.length > 0) {
      body.biographies = [
        {
          value: noteLines.join('\n'),
          contentType: 'TEXT_PLAIN',
        },
      ];
    }

    const userDefinedFields: Array<{ key: string; value: string }> = [];
    if (payload.licensePlate) {
      userDefinedFields.push({ key: 'ทะเบียนรถ', value: payload.licensePlate });
    }
    if (payload.bikeModel) {
      userDefinedFields.push({ key: 'รุ่นรถมอเตอร์ไซค์', value: payload.bikeModel });
    }
    if (userDefinedFields.length > 0) {
      body.userDefined = userDefinedFields;
    }

    const res = await fetch('https://people.googleapis.com/v1/people:createContact', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error?.message || `สร้างรายชื่อใน Google Contacts ล้มเหลว (HTTP ${res.status})`);
    }

    this.invalidateCache();
    return await res.json();
  }

  /**
   * Delete a contact from Google Contacts (requires confirmation beforehand)
   */
  public async deleteContact(resourceName: string): Promise<boolean> {
    const headers = await this.getAuthHeader();
    const res = await fetch(`https://people.googleapis.com/v1/${resourceName}:deleteContact`, {
      method: 'DELETE',
      headers,
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error?.message || `ลบรายชื่อใน Google Contacts ล้มเหลว (HTTP ${res.status})`);
    }

    this.invalidateCache();
    return true;
  }
}

export const googleContactsService = new GoogleContactsService();
