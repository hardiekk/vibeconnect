'use client';

import { Ban, CheckCircle2, Gavel, ShieldAlert, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { formatPaiseInr } from '@/lib/utils';

interface AdminMetrics {
  registeredUsers: number;
  verifiedAdultUsers: number;
  onlineUsers: number;
  waitingUsers: number;
  activeSessions: number;
  successfulPayments: number;
  totalRevenuePaise: number;
  openReports: number;
  suspendedAccounts: number;
  bannedAccounts: number;
  openAppeals: number;
}

interface Report {
  id: string;
  sessionId: string | null;
  reportedUserId: string;
  source: string;
  category: string;
  details: string;
  status: string;
  createdAt: string;
}

interface Appeal {
  id: string;
  userId: string;
  reason: string;
  status: string;
  createdAt: string;
}

export default function AdminDashboardPage() {
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [appeals, setAppeals] = useState<Appeal[]>([]);
  const [healthStatus, setHealthStatus] = useState<string>('checking');
  const [actionReason, setActionReason] = useState('Moderator safety action');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function loadAdminData() {
    try {
      const [mRes, rRes] = await Promise.all([
        apiFetch<{ metrics: AdminMetrics; systemHealth: { status: string } }>('/api/admin/metrics'),
        apiFetch<{ reports: Report[]; appeals: Appeal[] }>('/api/admin/reports'),
      ]);
      setMetrics(mRes.metrics);
      setHealthStatus(mRes.systemHealth.status);
      setReports(rRes.reports);
      setAppeals(rRes.appeals);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Moderator/Admin role with AAL2 MFA is required to view this workspace.'
      );
    }
  }

  useEffect(() => {
    void loadAdminData();
  }, []);

  async function runAction(payload: {
    action: string;
    targetUserId?: string;
    sessionId?: string;
    reportId?: string;
    suspensionHours?: number;
  }) {
    setNotice(null);
    setError(null);
    try {
      await apiFetch('/api/admin/moderation', {
        method: 'POST',
        body: JSON.stringify({ ...payload, reason: actionReason }),
      });
      setNotice(`Moderation action "${payload.action}" logged and executed.`);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Moderation action failed.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Admin Moderation Dashboard
          </h1>
          <p className="text-sm text-zinc-400">
            Real database metrics only. Every action is MFA-gated and written to the audit log.
          </p>
        </div>
        <Badge variant={healthStatus === 'ok' ? 'accent' : 'warning'}>
          System Health: {healthStatus}
        </Badge>
      </div>

      {error && <Alert variant="danger">{error}</Alert>}
      {notice && <Alert variant="info">{notice}</Alert>}

      {metrics && (
        <div className="grid gap-3 grid-cols-2 md:grid-cols-5">
          {[
            ['Registered Users', metrics.registeredUsers],
            ['Verified Adults', metrics.verifiedAdultUsers],
            ['Online Sockets', metrics.onlineUsers],
            ['Waiting Queue', metrics.waitingUsers],
            ['Active Sessions', metrics.activeSessions],
            ['Captured Payments', metrics.successfulPayments],
            ['Total Revenue', formatPaiseInr(metrics.totalRevenuePaise)],
            ['Open Reports', metrics.openReports],
            ['Suspended', metrics.suspendedAccounts],
            ['Banned', metrics.bannedAccounts],
          ].map(([label, val]) => (
            <Card key={String(label)}>
              <CardContent className="p-4">
                <p className="text-xs text-zinc-400">{label}</p>
                <p className="mt-1 font-mono text-xl font-bold text-white">{val}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {metrics && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Moderation Reason Note</CardTitle>
            <CardDescription>
              Attached to the immutable audit log for the next moderation action.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Input
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              placeholder="Reason for moderation decision..."
            />
          </CardContent>
        </Card>
      )}

      {metrics && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Safety Report Queue</CardTitle>
              <CardDescription>Human moderation review for user & triage reports.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {reports.length === 0 ? (
                <p className="text-sm text-zinc-400">No safety reports in database.</p>
              ) : (
                reports.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-lg border border-charcoal-800 bg-charcoal-950 p-3.5 text-sm space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant={r.status === 'open' ? 'danger' : 'neutral'}>
                        {r.category} · {r.status}
                      </Badge>
                      <span className="text-xs text-zinc-500">{r.source}</span>
                    </div>
                    <p className="text-zinc-200">{r.details}</p>
                    <p className="font-mono text-[11px] text-zinc-500">
                      Target: {r.reportedUserId}
                      {r.sessionId ? ` · Session: ${r.sessionId}` : ''}
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {r.sessionId && (
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() =>
                            runAction({
                              action: 'terminate_session',
                              sessionId: r.sessionId!,
                              reportId: r.id,
                            })
                          }
                        >
                          <ShieldAlert className="h-3.5 w-3.5" />
                          Kill Room
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          runAction({
                            action: 'suspend_user',
                            targetUserId: r.reportedUserId,
                            reportId: r.id,
                            suspensionHours: 24,
                          })
                        }
                      >
                        <Gavel className="h-3.5 w-3.5" />
                        Suspend 24h
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() =>
                          runAction({
                            action: 'ban_user',
                            targetUserId: r.reportedUserId,
                            reportId: r.id,
                          })
                        }
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Ban
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          runAction({
                            action: 'dismiss_report',
                            reportId: r.id,
                          })
                        }
                      >
                        Dismiss
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Appeal Review Queue</CardTitle>
              <CardDescription>Review user appeals for suspensions or bans.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {appeals.length === 0 ? (
                <p className="text-sm text-zinc-400">No appeals submitted.</p>
              ) : (
                appeals.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-lg border border-charcoal-800 bg-charcoal-950 p-3.5 text-sm space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs text-zinc-400">{a.userId}</span>
                      <Badge variant={a.status === 'open' ? 'warning' : 'neutral'}>
                        {a.status}
                      </Badge>
                    </div>
                    <p className="text-zinc-200">{a.reason}</p>
                    {a.status === 'open' && (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          onClick={() =>
                            runAction({ action: 'approve_appeal', targetUserId: a.userId })
                          }
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve & Reinstate
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            runAction({ action: 'reject_appeal', targetUserId: a.userId })
                          }
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </Button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

