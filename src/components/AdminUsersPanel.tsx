import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Mail, RefreshCw, ShieldBan, Users } from 'lucide-react';
import {
  ADMIN_EMAILS,
  isAdminEmail,
  isPreApprovedEmail,
  listAllUsersForAdmin,
  updateUserApprovalStatus,
  type AppUserRecord,
  type UserAccountStatus,
} from '../lib/cloudSync';

interface AdminUsersPanelProps {
  resendConfigured?: boolean;
  onNotify: (title: string, detail?: string, tone?: 'success' | 'info' | 'warning' | 'error') => void;
}

export const AdminUsersPanel: React.FC<AdminUsersPanelProps> = ({ resendConfigured = false, onNotify }) => {
  const [users, setUsers] = useState<AppUserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listAllUsersForAdmin();
      setUsers(list);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load users list.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleSetStatus = async (user: AppUserRecord, status: UserAccountStatus) => {
    setBusyUid(user.uid);
    try {
      await updateUserApprovalStatus(user.uid, status);
      setUsers((prev) => prev.map((u) => (u.uid === user.uid ? { ...u, status } : u)));
      onNotify(
        `${user.displayName} → ${status.toUpperCase()}`,
        status === 'approved'
          ? `${user.email} can now use the trading terminal.`
          : status === 'blocked'
            ? `${user.email} is blocked from the app.`
            : `${user.email} is back in pending review.`,
        status === 'approved' ? 'success' : status === 'blocked' ? 'warning' : 'info'
      );
    } catch (err: unknown) {
      onNotify(
        'Update failed',
        err instanceof Error ? err.message : 'Could not update user status.',
        'error'
      );
    } finally {
      setBusyUid(null);
    }
  };

  const pendingCount = users.filter((u) => u.status === 'pending' && !isPreApprovedEmail(u.email)).length;
  const approvedCount = users.filter((u) => u.status === 'approved' || (u.status === 'pending' && isPreApprovedEmail(u.email))).length;
  const blockedCount = users.filter((u) => u.status === 'blocked').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-display font-semibold text-slate-100 flex items-center gap-2">
            <Users className="w-5 h-5 text-blue-400" />
            Admin Access Control
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Review every person who signs up. Nobody can use the trading terminal or save cloud data until you approve them.
          </p>
        </div>

        <button
          onClick={loadUsers}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Users
        </button>
      </div>

      {/* Real Email Approval Notification Status */}
      <div
        className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
          resendConfigured
            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
            : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
        }`}
      >
        <div className="flex items-start gap-2.5">
          <Mail className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">
              {resendConfigured
                ? `Email Signup Alerts Active → ${ADMIN_EMAILS.join(', ')}`
                : 'Automatic Email Alerts Not Configured Yet'}
            </div>
            <div className="mt-0.5 opacity-90">
              {resendConfigured
                ? 'Every new pending signup automatically emails both admins with a direct link back here to Approve or Block.'
                : `To receive automatic emails at ${ADMIN_EMAILS.join(' & ')} when someone signs up, add your free RESEND_API_KEY (from resend.com) in server Secrets / Render Environment. Until then, all new signups stay locked in Pending here until an admin approves them.`}
            </div>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'Pending Approval', value: pendingCount, color: 'text-amber-400' },
          { label: 'Approved Users', value: approvedCount, color: 'text-emerald-400' },
          { label: 'Blocked', value: blockedCount, color: 'text-rose-400' },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-slate-800 bg-[#111827] p-4">
            <div className="text-xs text-slate-400">{stat.label}</div>
            <div className={`mt-1 font-mono tabular-nums text-2xl font-semibold ${stat.color}`}>
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Users Table */}
      <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0D1320] text-[11px] text-slate-400">
                <th className="py-3 px-4">Name</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Signed Up</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Loading registered users...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    No users have signed up yet.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isSelfAdmin = isAdminEmail(u.email);
                  const isPreVerified = isPreApprovedEmail(u.email) && u.status === 'pending' && !isSelfAdmin;
                  return (
                    <tr key={u.uid} className="hover:bg-slate-800/30">
                      <td className="py-3 px-4 font-semibold text-slate-100 whitespace-nowrap">
                        {u.displayName} {isSelfAdmin && <span className="text-[10px] text-sky-400 ml-1">(Admin)</span>}
                      </td>
                      <td className="py-3 px-4 text-slate-300 whitespace-nowrap">{u.email}</td>
                      <td className="py-3 px-4 text-slate-400 whitespace-nowrap font-mono tabular-nums">
                        {u.createdAtMs ? new Date(u.createdAtMs).toLocaleDateString() : '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {u.status === 'approved' || isPreVerified ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {isPreVerified ? 'Verified (Pre-Approved)' : 'Approved'}
                          </span>
                        ) : u.status === 'blocked' ? (
                          <span className="inline-flex items-center gap-1 text-rose-400 font-semibold">
                            <ShieldBan className="w-3.5 h-3.5" />
                            Blocked
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-400 font-semibold">
                            <Clock className="w-3.5 h-3.5" />
                            Pending
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {isSelfAdmin ? (
                          <span className="text-[11px] text-slate-500">Owner</span>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <a
                              href={`mailto:${encodeURIComponent(u.email)}?subject=${encodeURIComponent('AegisQuant Trader Account Access')}`}
                              className="px-2 py-1 rounded border border-slate-700 hover:bg-slate-800 text-sky-300 text-[11px] font-medium inline-flex items-center gap-1"
                              title={`Email ${u.email}`}
                            >
                              <Mail className="w-3 h-3" />
                              Email
                            </a>
                            {u.status !== 'approved' && (
                              <button
                                onClick={() => handleSetStatus(u, 'approved')}
                                disabled={busyUid === u.uid}
                                className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 text-white text-[11px] font-semibold"
                              >
                                Approve
                              </button>
                            )}
                            {u.status !== 'pending' && (
                              <button
                                onClick={() => handleSetStatus(u, 'pending')}
                                disabled={busyUid === u.uid}
                                className="px-2.5 py-1 rounded border border-slate-700 hover:bg-slate-800 text-slate-200 text-[11px] font-medium"
                              >
                                Pending
                              </button>
                            )}
                            {u.status !== 'blocked' && (
                              <button
                                onClick={() => handleSetStatus(u, 'blocked')}
                                disabled={busyUid === u.uid}
                                className="px-2.5 py-1 rounded bg-rose-600/90 hover:bg-rose-500 disabled:bg-slate-800 text-white text-[11px] font-semibold"
                              >
                                Block
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
