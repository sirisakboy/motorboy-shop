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

class GoogleContactsService {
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
   * List contacts from the user's Google account
   */
  public async listContacts(pageSize = 100): Promise<{
    connections: GoogleContactPerson[];
    totalPeople: number;
    nextPageToken?: string;
  }> {
    const headers = await this.getAuthHeader();
    const url = new URL('https://people.googleapis.com/v1/people/me/connections');
    url.searchParams.set('pageSize', String(pageSize));
    url.searchParams.set(
      'personFields',
      'names,phoneNumbers,emailAddresses,organizations,addresses,biographies,photos,userDefined'
    );
    url.searchParams.set('sortOrder', 'LAST_MODIFIED_DESCENDING');

    const res = await fetch(url.toString(), {
      method: 'GET',
      headers,
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error?.message || `ดึงข้อมูล Contacts ล้มเหลว (HTTP ${res.status})`);
    }

    const data = await res.json();
    return {
      connections: data.connections || [],
      totalPeople: data.totalPeople || (data.connections ? data.connections.length : 0),
      nextPageToken: data.nextPageToken,
    };
  }

  /**
   * Search contacts by keyword
   */
  public async searchContacts(query: string, pageSize = 30): Promise<GoogleContactPerson[]> {
    if (!query.trim()) return [];
    const headers = await this.getAuthHeader();
    const url = new URL('https://people.googleapis.com/v1/people:searchContacts');
    url.searchParams.set('query', query.trim());
    url.searchParams.set('pageSize', String(pageSize));
    url.searchParams.set(
      'readMask',
      'names,phoneNumbers,emailAddresses,organizations,addresses,biographies,photos,userDefined'
    );

    const res = await fetch(url.toString(), {
      method: 'GET',
      headers,
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error?.message || `ค้นหา Contacts ล้มเหลว (HTTP ${res.status})`);
    }

    const data = await res.json();
    return (data.results || []).map((r: any) => r.person).filter(Boolean);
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

    return true;
  }
}

export const googleContactsService = new GoogleContactsService();
