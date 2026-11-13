import React, { useState, useEffect } from 'react';
import { X, Calendar as CalendarIcon, Loader2, AlertTriangle } from 'lucide-react';
import { getAccessToken, signInWithGoogleCalendar } from '../services/authService';

interface CalendarModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CalendarModal: React.FC<CalendarModalProps> = ({ isOpen, onClose }) => {
  const [events, setEvents] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      fetchEvents();
    }
  }, [isOpen]);

  const fetchEvents = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        throw new Error('กรุณาเข้าสู่ระบบด้วย Google ก่อนใช้งานปฏิทิน');
      }

      const response = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events?orderBy=startTime&singleEvents=true&timeMin=${new Date().toISOString()}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (!response.ok) {
        throw new Error('ไม่สามารถดึงข้อมูลปฏิทินได้');
      }

      const data = await response.json();
      setEvents(data.items || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setError(null);
    try {
      await signInWithGoogleCalendar();
      fetchEvents();
    } catch (err: any) {
      setError('ไม่สามารถลงชื่อเข้าใช้ได้');
    } finally {
      setIsSigningIn(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-lg max-h-[80dvh] flex flex-col shadow-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarIcon className="w-5 h-5 text-amber-400" />
            <h3 className="font-bold text-white">ตารางนัดหมายงานซ่อม (Google Calendar)</h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          {isLoading && <div className="flex justify-center p-4"><Loader2 className="w-6 h-6 animate-spin text-amber-400" /></div>}
          {error && (
            <div className="flex flex-col gap-4">
              <div className="text-rose-400 text-sm flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> {error}</div>
              {error.includes('เข้าสู่ระบบ') && (
                <button 
                  onClick={handleSignIn}
                  disabled={isSigningIn}
                  className="bg-amber-500 hover:bg-amber-600 text-white font-bold py-2 px-4 rounded-lg flex items-center justify-center gap-2"
                >
                  {isSigningIn ? <Loader2 className="w-4 h-4 animate-spin" /> : 'ลงชื่อเข้าใช้ด้วย Google'}
                </button>
              )}
            </div>
          )}
          {!isLoading && !error && events.length === 0 && <p className="text-slate-400 text-sm">ไม่พบตารางนัดหมาย</p>}
          {!isLoading && !error && events.map((event) => (
            <div key={event.id} className="p-3 mb-2 rounded-lg bg-slate-800 text-slate-200 text-sm">
              <p className="font-bold">{event.summary}</p>
              <p className="text-xs text-slate-400">
                {new Date(event.start.dateTime || event.start.date).toLocaleString()}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
