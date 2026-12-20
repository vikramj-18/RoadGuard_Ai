import { useState } from 'react';
import { Shield, ArrowRight, Activity, Eye, MapPin, Cpu } from 'lucide-react';
import { SAMPLE_IMAGES } from '../types.ts';
import { AlertBanner } from './ui/Primitives.tsx';

export function AuthGate({ onSignIn }: { onSignIn: () => Promise<void> }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  const handleGoogleLogin = async () => {
    setError('');
    setLoading(true);
    try {
      await onSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#080D18] text-slate-100 grid lg:grid-cols-12 items-stretch">
      <div className="relative hidden lg:flex lg:col-span-7 flex-col justify-between p-12 overflow-hidden border-r border-[#1E2D44] bg-gradient-to-br from-[#0c1424] via-[#080D18] to-[#0a1929]">
        {!imgFailed && (
          <img
            src={SAMPLE_IMAGES.authBg}
            alt="Aerial night road network interchange"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#080D18] via-[#080D18]/78 to-[#080D18]/50" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#39A9FF]/15 border border-[#39A9FF]/40 flex items-center justify-center text-[#39A9FF]">
            <Shield className="w-5 h-5" aria-hidden="true" />
          </div>
          <span className="font-display text-lg font-semibold tracking-tight text-white">
            ROADGUARD AI
          </span>
        </div>

        <div className="relative z-10 max-w-xl space-y-6 rg-view-enter">
          <p className="text-xs font-medium text-[#26D9C8] tracking-wide">
            Predict. Prevent. Protect.
          </p>
          <h1 className="text-4xl font-semibold tracking-tight text-white leading-[1.15] text-balance">
            Autonomous multi-agent road safety intelligence.
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed max-w-lg">
            Unify trajectory collision prediction, behaviour analysis, dynamic corridor risk scoring, pedestrian protection, digital twin simulation, and human-authorized emergency coordination inside one operational command workspace.
          </p>

          <div className="grid grid-cols-2 gap-x-8 gap-y-6 pt-6 border-t border-white/10">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[#39A9FF] text-xs font-medium">
                <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Multi-Agent Reasoning</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Mathematical TTC/CPA solvers paired with structured specialist agents.
              </p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[#26D9C8] text-xs font-medium">
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Live Geospatial Services</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                OpenStreetMap layers, Open-Meteo weather, and OSRM routing.
              </p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[#FFB84D] text-xs font-medium">
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Transparent Provenance</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Uncalibrated estimates and sample data are always clearly labeled.
              </p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[#38D99B] text-xs font-medium">
                <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Human-in-the-Loop</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Emergency actions and verifications strictly require authorization.
              </p>
            </div>
          </div>
        </div>

        <p className="relative z-10 text-xs text-slate-400">
          Role-based access control · Operational audit logs · Persistent cloud workspace
        </p>
      </div>

      <div className="lg:col-span-5 flex items-center justify-center p-6 sm:p-10 lg:p-12 bg-[#080D18]">
        <div className="w-full max-w-sm space-y-8 rg-view-enter">
          <div className="lg:hidden flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#39A9FF]/15 border border-[#39A9FF]/40 flex items-center justify-center text-[#39A9FF]">
              <Shield className="w-5 h-5" aria-hidden="true" />
            </div>
            <span className="font-display text-lg font-semibold text-white">ROADGUARD AI</span>
          </div>

          <div className="space-y-2">
            <h2 className="text-2xl font-semibold tracking-tight text-white">
              Access Command Workspace
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Sign in with your verified Google account to enter the operational intelligence console.
            </p>
          </div>

          {error && <AlertBanner tone="error" message={error} onDismiss={() => setError('')} />}

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGoogleLogin()}
            className="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-lg bg-[#39A9FF] text-[#080D18] text-sm font-semibold hover:bg-[#5cb8ff] active:scale-[0.99] disabled:opacity-60 transition-all cursor-pointer"
          >
            <span>{loading ? 'Authenticating...' : 'Continue with Google'}</span>
            {!loading && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
          </button>

          <div className="pt-6 border-t border-[#1E2D44] space-y-2.5 text-xs text-slate-400 leading-relaxed">
            <p>
              New accounts start with <strong className="text-slate-200">Viewer</strong> access. Administrators can assign Traffic Authority, Road Safety Analyst, or Emergency Coordinator roles in Administration &amp; Settings.
            </p>
            <p>
              Authentication uses Google Sign-In via Firebase. All API keys and AI reasoning stay exclusively on the backend server.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
