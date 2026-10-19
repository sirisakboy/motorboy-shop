import React, { useState, useEffect, useCallback } from 'react';
import { Play, Square, RefreshCw, AlertTriangle, CheckCircle, XCircle, Bot, Zap } from 'lucide-react';

interface AgentConfig {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  intervalMs: number;
  lastRun?: string;
  nextRun?: string;
}

interface AgentState {
  id: string;
  status: 'stopped' | 'running' | 'error' | 'paused';
  lastRun?: string;
  lastResult?: {
    status: string;
    message: string;
    details?: any[];
  };
  errorCount: number;
  totalRuns: number;
}

interface AgentDashboardProps {
  onNotify?: (msg: string) => void;
}

export const AgentDashboard: React.FC<AgentDashboardProps> = ({ onNotify }) => {
  const [configs, setConfigs] = useState<AgentConfig[]>([]);
  const [states, setStates] = useState<AgentState[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchAgents = useCallback(async () => {
    try {
      const res = await fetch('/api/agents');
      const data = await res.json();
      if (data.status === 'ok') {
        setConfigs(data.configs);
        setStates(data.states);
      }
    } catch (err) {
      console.error('Failed to fetch agents:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAgents();
    const interval = setInterval(fetchAgents, 10000); // Refresh every 10s
    return () => clearInterval(interval);
  }, [fetchAgents]);

  /** ส่งสต็อกจริงจากร้านให้ agent (อ่านจาก localStorage) ก่อนสั่ง start */
  const syncWatchData = async (): Promise<string> => {
    try {
      let inventory: unknown[] = [];
      try {
        const raw = localStorage.getItem('motorboy:inventory:v3');
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) inventory = parsed;
      } catch { /* ไม่มีสต็อกก็ข้าม */ }
      const res = await fetch('/api/agents/watch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inventory }),
      });
      const data = await res.json();
      if (data.status === 'ok') {
        const n = data.stock?.details?.length ?? 0;
        return `ซิงก์สต็อก ${data.watched?.inventory ?? inventory.length} รายการ (ใกล้หมด ${n})`;
      }
      return 'ซิงก์ข้อมูลไม่สำเร็จ';
    } catch {
      return 'ซิงก์ข้อมูลไม่สำเร็จ (ต่อเซิร์ฟเวอร์ไม่ได้)';
    }
  };

  const handleStart = async (id: string) => {
    try {
      if (id === 'stock_monitor' || id === 'job_monitor') {
        onNotify?.(await syncWatchData());
      }
      const res = await fetch(`/api/agents/${id}/start`, { method: 'POST' });
      const data = await res.json();
      if (data.ok) {
        onNotify?.(`Started agent: ${id}`);
        fetchAgents();
      } else {
        onNotify?.(`Error: ${data.message}`);
      }
    } catch (err) {
      onNotify?.('Failed to start agent');
    }
  };

  const handleStop = async (id: string) => {
    try {
      const res = await fetch(`/api/agents/${id}/stop`, { method: 'POST' });
      const data = await res.json();
      if (data.ok) {
        onNotify?.(`Stopped agent: ${id}`);
        fetchAgents();
      } else {
        onNotify?.(`Error: ${data.message}`);
      }
    } catch (err) {
      onNotify?.('Failed to stop agent');
    }
  };

  const handleRun = async (id: string) => {
    try {
      if (id === 'stock_monitor' || id === 'job_monitor') {
        await syncWatchData();
      }
      const res = await fetch(`/api/agents/${id}/run`, { method: 'POST' });
      const data = await res.json();
      if (data.ok) {
        onNotify?.(`ตรวจสอบเรียบร้อย (${id}): ${data.result?.message || 'สำเร็จ'}`);
        fetchAgents();
      } else {
        onNotify?.(`Error: ${data.message}`);
      }
    } catch (err) {
      onNotify?.('Failed to run agent');
    }
  };

  const handleStartAll = async () => {
    try {
      onNotify?.(await syncWatchData());
      const res = await fetch('/api/agents/start-all', { method: 'POST' });
      const data = await res.json();
      if (data.ok) {
        onNotify?.('Started all agents');
        fetchAgents();
      }
    } catch (err) {
      onNotify?.('Failed to start all agents');
    }
  };

  const handleStopAll = async () => {
    try {
      const res = await fetch('/api/agents/stop-all', { method: 'POST' });
      const data = await res.json();
      if (data.ok) {
        onNotify?.('Stopped all agents');
        fetchAgents();
      }
    } catch (err) {
      onNotify?.('Failed to stop all agents');
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'running':
        return <Play className="w-4 h-4 text-green-400" />;
      case 'stopped':
        return <Square className="w-4 h-4 text-gray-400" />;
      case 'error':
        return <XCircle className="w-4 h-4 text-red-400" />;
      default:
        return <AlertTriangle className="w-4 h-4 text-yellow-400" />;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'running':
        return 'bg-green-900/30 border-green-700';
      case 'stopped':
        return 'bg-gray-900/30 border-gray-700';
      case 'error':
        return 'bg-red-900/30 border-red-700';
      default:
        return 'bg-yellow-900/30 border-yellow-700';
    }
  };

  const getAgentIcon = (id: string) => {
    switch (id) {
      case 'stock_monitor':
        return '📦';
      case 'job_monitor':
        return '🔧';
      case 'auto_repair':
        return '🤖';
      case 'smart_invoice':
        return '💰';
      default:
        return '⚙️';
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <RefreshCw className="w-6 h-6 text-blue-400 animate-spin" />
        <span className="ml-2 text-gray-400">Loading agents...</span>
      </div>
    );
  }

  const runningCount = states.filter(s => s.status === 'running').length;

  return (
    <div className="p-4 bg-gray-900 rounded-lg border border-gray-700">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Bot className="w-5 h-5 text-blue-400" />
          <h3 className="text-lg font-semibold text-white">Agent Workers</h3>
          <span className="px-2 py-0.5 text-xs rounded-full bg-blue-900/50 text-blue-300">
            {runningCount}/{states.length} running
          </span>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleStartAll}
            className="px-3 py-1 text-sm bg-green-600 hover:bg-green-500 text-white rounded flex items-center gap-1"
          >
            <Play className="w-3 h-3" /> Start All
          </button>
          <button
            onClick={handleStopAll}
            className="px-3 py-1 text-sm bg-red-600 hover:bg-red-500 text-white rounded flex items-center gap-1"
          >
            <Square className="w-3 h-3" /> Stop All
          </button>
          <button
            onClick={fetchAgents}
            className="px-3 py-1 text-sm bg-gray-600 hover:bg-gray-500 text-white rounded flex items-center gap-1"
          >
            <RefreshCw className="w-3 h-3" /> Refresh
          </button>
        </div>
      </div>

      {/* Agent Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {configs.map((config) => {
          const state = states.find(s => s.id === config.id);
          const isRunning = state?.status === 'running';

          return (
            <div
              key={config.id}
              className={`p-3 rounded-lg border ${getStatusColor(state?.status || 'stopped')}`}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xl">{getAgentIcon(config.id)}</span>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-white">{config.name}</span>
                      {getStatusIcon(state?.status || 'stopped')}
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5">{config.description}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => handleRun(config.id)}
                    title="สั่งรันตรวจทันที"
                    className="px-2 py-1 text-xs rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center gap-1 cursor-pointer transition"
                  >
                    <Zap className="w-3 h-3 text-amber-400" />
                    <span>ตรวจทันที</span>
                  </button>
                  <button
                    onClick={() => isRunning ? handleStop(config.id) : handleStart(config.id)}
                    className={`px-2 py-1 text-xs rounded font-medium cursor-pointer transition ${
                      isRunning
                        ? 'bg-rose-600 hover:bg-rose-500 text-white'
                        : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    }`}
                  >
                    {isRunning ? 'Stop' : 'Start'}
                  </button>
                </div>
              </div>

              {/* Stats */}
              <div className="mt-2 flex items-center gap-4 text-xs text-gray-400">
                <span>Runs: {state?.totalRuns || 0}</span>
                {state?.errorCount ? (
                  <span className="text-red-400">Errors: {state.errorCount}</span>
                ) : null}
                {state?.lastRun && (
                  <span>Last: {new Date(state.lastRun).toLocaleTimeString('th-TH')}</span>
                )}
              </div>

              {/* Last Result */}
              {state?.lastResult && (
                <div className="mt-2 p-2 rounded bg-black/30 text-xs">
                  <div className="flex items-center gap-1">
                    {state.lastResult.status === 'ok' ? (
                      <CheckCircle className="w-3 h-3 text-green-400" />
                    ) : state.lastResult.status === 'warning' ? (
                      <AlertTriangle className="w-3 h-3 text-yellow-400" />
                    ) : (
                      <XCircle className="w-3 h-3 text-red-400" />
                    )}
                    <span className="text-gray-300">{state.lastResult.message}</span>
                  </div>
                  {state.lastResult.details && state.lastResult.details.length > 0 && (
                    <div className="mt-1 text-gray-500 space-y-0.5">
                      {(state.lastResult.details as Array<{ partName?: string; message?: string; title?: string }>).slice(0, 5).map((d, i) => (
                        <div key={i}>• {d.partName || d.message || d.title || 'รายการ'}</div>
                      ))}
                      {state.lastResult.details.length > 5 && (
                        <div>…และอีก {state.lastResult.details.length - 5} รายการ</div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
