import { Lock, Scale, ShieldCheck, VideoOff } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function SafetyPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Safety & Privacy Disclosures</h1>
        <p className="text-sm text-zinc-400">
          Transparent policies governing adult verification, SFU media routing, moderation, and
          data minimization.
        </p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-accent">
            <ShieldCheck className="h-5 w-5" />
            <CardTitle className="text-base">Strict Adults-Only (18+) Access</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="text-sm text-zinc-300 space-y-2">
          <p>
            VibeConnect does not allow minors under any circumstances. Public matching requires
            third-party adult age assurance (beyond a self-declared checkbox). Only provider
            verification references and outcomes are retained—raw identity documents are never
            stored on our servers.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-accent">
            <Lock className="h-5 w-5" />
            <CardTitle className="text-base">Network Privacy & Media Architecture</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="text-sm text-zinc-300 space-y-2">
          <p>
            All audio and video streams route through LiveKit Cloud&apos;s managed Selective
            Forwarding Unit (SFU) over TLS/DTLS-SRTP. Your direct IP address is never exposed to
            your conversation partner.
          </p>
          <p className="text-zinc-400">
            Note: Because server-side safety moderation tools may inspect safety signals when
            enabled, we do not make misleading end-to-end encryption claims.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-accent">
            <VideoOff className="h-5 w-5" />
            <CardTitle className="text-base">No Permanent Call Recording</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="text-sm text-zinc-300 space-y-2">
          <p>
            Video conversations are ephemeral and are never permanently recorded or archived. If
            automated video safety triage is configured, detections are treated as preliminary
            signals routed to trained human moderators—never as infallible grounds for
            irreversible automated bans.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-accent">
            <Scale className="h-5 w-5" />
            <CardTitle className="text-base">Reporting, Blocking & Appeals</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="text-sm text-zinc-300 space-y-2">
          <p>
            Blocking a user immediately ends any active session and permanently prevents rematching.
            Reporting immediately alerts the moderation queue. Suspended or banned users can submit
            a written appeal on the Account page for human moderator review.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

