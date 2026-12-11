import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Crown, Loader2, RefreshCw, Search, Shield, ShieldCheck, Users, X } from "lucide-react";
import { AdminUserSummary, AuthUser, PlanTier, UserRole } from "../types";
import { apiFetch } from "../utils/authSession";

interface AdminModalProps {
  isOpen: boolean;
  currentUser: AuthUser;
  onClose: () => void;
  onSubscriptionChanged?: () => void;
}

interface AdminTotals {
  totalUsers: number;
  admins: number;
  proPlans: number;
  standardPlans: number;
  freePlans: number;
}

export default function AdminModal({
  isOpen,
  currentUser,
  onClose,
  onSubscriptionChanged,
}: AdminModalProps) {
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [bootstrapAdmins, setBootstrapAdmins] = useState<string[]>([]);
  const [totals, setTotals] = useState<AdminTotals>({
    totalUsers: 0,
    admins: 0,
    proPlans: 0,
    standardPlans: 0,
    freePlans: 0,
  });
  const [search, setSearch] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setError(null);
    setIsLoading(true);
    try {
      const res = await apiFetch("/api/admin/users");
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not load user directory.");
      }
      setUsers(Array.isArray(data.users) ? data.users : []);
      setBootstrapAdmins(
        Array.isArray(data.bootstrapAdminEmails) ? data.bootstrapAdminEmails : []
      );
      if (data.totals) setTotals(data.totals);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin data.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      void loadUsers();
    }
  }, [isOpen, loadUsers]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q) ||
        u.planId.toLowerCase().includes(q)
    );
  }, [users, search]);

  const handlePlanChange = async (userId: string, planId: PlanTier) => {
    setError(null);
    setBusyUserId(userId);
    try {
      const res = await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}/plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not update user plan.");
      }
      if (data.user) {
        setUsers((prev) => prev.map((u) => (u.id === userId ? data.user : u)));
      }
      if (userId === currentUser.id) {
        onSubscriptionChanged?.();
      }
      void loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update user plan.");
    } finally {
      setBusyUserId(null);
    }
  };

  const handleRoleChange = async (userId: string, role: UserRole) => {
    setError(null);
    setBusyUserId(userId);
    try {
      const res = await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not update user role.");
      }
      if (data.user) {
        setUsers((prev) => prev.map((u) => (u.id === userId ? data.user : u)));
      }
      void loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update user role.");
    } finally {
      setBusyUserId(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-2 sm:p-4">
      <div className="relative w-full max-w-4xl max-h-[94dvh] sm:max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
        <div className="flex items-start sm:items-center justify-between gap-3 sm:gap-4 border-b border-slate-200 px-4 sm:px-6 py-3.5 sm:py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 border border-amber-200">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
                Admin Console
              </h2>
              <p className="text-xs text-slate-500 truncate">
                Signed in as <span className="font-semibold text-slate-700">@{currentUser.username}</span> ({currentUser.email}) · Full Pro privileges active
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close admin console"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <Users className="h-3.5 w-3.5 text-blue-600" />
                <span>Total Users</span>
              </div>
              <div className="mt-1 font-mono-num text-xl font-bold text-slate-900">
                {totals.totalUsers}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <Shield className="h-3.5 w-3.5 text-amber-600" />
                <span>Admins</span>
              </div>
              <div className="mt-1 font-mono-num text-xl font-bold text-slate-900">
                {totals.admins}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <Crown className="h-3.5 w-3.5 text-emerald-600" />
                <span>Pro Plans</span>
              </div>
              <div className="mt-1 font-mono-num text-xl font-bold text-slate-900">
                {totals.proPlans}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Standard / Free
              </div>
              <div className="mt-1 font-mono-num text-xl font-bold text-slate-900">
                {totals.standardPlans} / {totals.freePlans}
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search users by @username, Gmail, role, or plan..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-9 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => void loadUsers()}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 overflow-hidden">
            {isLoading && users.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                <span>Loading registered accounts...</span>
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                No accounts matched your search.
              </div>
            ) : (
              <>
                {/* Mobile / Portrait Tablet Cards */}
                <div className="md:hidden divide-y divide-slate-100">
                  {filteredUsers.map((u) => {
                    const isPrimaryAdmin = bootstrapAdmins.includes(u.email.toLowerCase());
                    const isSelf = u.id === currentUser.id;
                    const isBusy = busyUserId === u.id;
                    return (
                      <div key={u.id} className="p-3.5 flex flex-col gap-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-semibold text-slate-900">@{u.username}</span>
                              {u.role === "admin" && (
                                <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                                  Admin
                                </span>
                              )}
                              {isSelf && (
                                <span className="text-[10px] font-medium text-blue-600">(You)</span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">{u.email}</div>
                          </div>

                          <div className="text-right font-mono-num text-[11px] text-slate-500 shrink-0">
                            <div>{u.generationsUsed} takes</div>
                            <div>{u.wordsGenerated.toLocaleString()}w</div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] font-medium text-slate-500 mb-1">
                              Plan
                            </label>
                            <select
                              value={u.planId}
                              disabled={isBusy || u.role === "admin"}
                              onChange={(e) =>
                                void handlePlanChange(u.id, e.target.value as PlanTier)
                              }
                              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 disabled:bg-slate-100 disabled:text-slate-500"
                            >
                              <option value="free">Free (300w/day)</option>
                              <option value="standard">Standard (1,000w)</option>
                              <option value="pro">Pro (Unlimited)</option>
                            </select>
                          </div>

                          <div>
                            <label className="block text-[10px] font-medium text-slate-500 mb-1">
                              Role
                            </label>
                            <select
                              value={u.role}
                              disabled={isBusy || isPrimaryAdmin || isSelf}
                              onChange={(e) =>
                                void handleRoleChange(u.id, e.target.value as UserRole)
                              }
                              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 disabled:bg-slate-100 disabled:text-slate-500"
                            >
                              <option value="user">User</option>
                              <option value="admin">Admin</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop / Landscape Tablet Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Account</th>
                        <th className="px-4 py-3">Usage</th>
                        <th className="px-4 py-3">Plan</th>
                        <th className="px-4 py-3">Role</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredUsers.map((u) => {
                        const isPrimaryAdmin = bootstrapAdmins.includes(u.email.toLowerCase());
                        const isSelf = u.id === currentUser.id;
                        const isBusy = busyUserId === u.id;
                        return (
                          <tr key={u.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-slate-900">@{u.username}</span>
                                {u.role === "admin" && (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                                    Admin
                                  </span>
                                )}
                                {isSelf && (
                                  <span className="text-[10px] font-medium text-blue-600">(You)</span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500">{u.email}</div>
                            </td>

                            <td className="px-4 py-3 font-mono-num text-[11px] text-slate-600">
                              <div>{u.generationsUsed} takes · {u.wordsGenerated.toLocaleString()}w</div>
                              <div className="text-slate-400">{u.customVoicesCount} custom uploads</div>
                            </td>

                            <td className="px-4 py-3">
                              <select
                                value={u.planId}
                                disabled={isBusy || u.role === "admin"}
                                onChange={(e) =>
                                  void handlePlanChange(u.id, e.target.value as PlanTier)
                                }
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 disabled:bg-slate-100 disabled:text-slate-500"
                              >
                                <option value="free">Free (300w/day)</option>
                                <option value="standard">Standard (1,000w)</option>
                                <option value="pro">Pro (Unlimited)</option>
                              </select>
                            </td>

                            <td className="px-4 py-3">
                              <select
                                value={u.role}
                                disabled={isBusy || isPrimaryAdmin || isSelf}
                                onChange={(e) =>
                                  void handleRoleChange(u.id, e.target.value as UserRole)
                                }
                                title={
                                  isPrimaryAdmin
                                    ? "Primary owner admin account"
                                    : isSelf
                                      ? "Cannot demote yourself"
                                      : "Change role"
                                }
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 disabled:bg-slate-100 disabled:text-slate-500"
                              >
                                <option value="user">User</option>
                                <option value="admin">Admin</option>
                              </select>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
