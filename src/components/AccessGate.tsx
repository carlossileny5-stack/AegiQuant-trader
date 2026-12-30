import React from 'react';
import { Clock, LogIn, LogOut, Mail, MessageCircle, RefreshCw, ShieldBan, ShieldCheck } from 'lucide-react';
import type { UserAccountStatus } from '../lib/cloudSync';
import { OfflineIndicator } from './OfflineIndicator';

interface AccessGateProps {
  mode: 'loading' | 'signed_out' | UserAccountStatus;
  userEmail?: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onRecheck: () => void;
  checking?: boolean;
}

export const AccessGate: React.FC<AccessGateProps> = ({
  mode,
  userEmail,
  onSignIn,
  onSignOut,
  onRecheck,
  checking = false,
}) => {
  return (
    <div className="min-h-screen bg-[#0B0F19] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#111827] p-7 space-y-6">
        <div className="space-y-2 text-center">
          <div className="mx-auto w-11 h-11 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
            {mode === 'blocked' ? (
              <ShieldBan className="w-5 h-5 text-rose-400" />
            ) : mode === 'pending' ? (
              <Clock className="w-5 h-5 text-amber-400" />
            ) : (
              <ShieldCheck className="w-5 h-5 text-blue-400" />
            )}
          </div>
          <h1 className="font-display text-xl font-bold tracking-tight text-slate-100">
            AegisQuant Trader
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            {mode === 'loading'
              ? 'Checking account access...'
              : mode === 'signed_out'
                ? 'Private AI market analysis terminal. Sign in with Google to request access—only approved accounts can enter, and only the administrator can view registered users.'
                : mode === 'blocked'
                  ? `Access for ${userEmail || 'this account'} has been blocked by the administrator.`
                  : `Your account (${userEmail || ''}) is waiting for administrator approval before you can access the trading terminal.`}
          </p>
        </div>

        {mode === 'signed_out' && (
          <button
            onClick={onSignIn}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors"
          >
            <LogIn className="w-4 h-4" />
            Sign in with Google
          </button>
        )}

        {(mode === 'pending' || mode === 'blocked') && (
          <div className="flex items-center gap-2">
            {mode === 'pending' && (
              <button
                onClick={onRecheck}
                disabled={checking}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 text-white text-xs font-semibold transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                {checking ? 'Checking...' : 'Check Approval Status'}
              </button>
            )}
            <button
              onClick={onSignOut}
              className={`${mode === 'blocked' ? 'w-full' : ''} inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 text-xs font-medium transition-colors`}
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        )}

        <div className="pt-4 border-t border-slate-800 space-y-2.5 text-center">
          <div className="text-[11px] font-medium text-slate-400">
            Need approval or live support?
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <a
              href="https://wa.me/27735711597"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 border border-emerald-500/30 hover:bg-emerald-600/30 text-emerald-300 text-xs font-medium"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              +27735711597
            </a>
            <a
              href="mailto:Mingokhoza@gmail.com"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs font-medium"
            >
              <Mail className="w-3.5 h-3.5" />
              Mingokhoza@gmail.com
            </a>
          </div>
          <div className="pt-2 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
            designed by <span className="text-sky-400">MINGO WALKER</span>
          </div>
        </div>
      </div>
      <OfflineIndicator />
    </div>
  );
};
