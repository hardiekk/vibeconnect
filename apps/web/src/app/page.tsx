import { ArrowRight, Lock, ShieldCheck, Timer, Video } from 'lucide-react';
import Link from 'next/link';
import { ServiceReadinessBanner } from '@/components/layout/config-guard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function LandingPage() {
  return (
    <div className="space-y-10">
      <section className="rounded-2xl border border-charcoal-800 bg-charcoal-900/70 p-6 sm:p-10">
        <div className="max-w-2xl space-y-5">
          <Badge variant="accent">Adults 18+ Only · Managed SFU Video</Badge>
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-5xl">
            Spontaneous video discovery, built privacy-first.
          </h1>
          <p className="text-base leading-relaxed text-zinc-400 sm:text-lg">
            Meet verified adults in real-time one-to-one video conversations. No direct
            peer-to-peer IP exposure, no permanent call recording, and server-verified
            time passes that debit only while you are actually connected.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link href="/chat">
              <Button size="lg">
                Start Video Chat
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
            <Link href="/setup">
              <Button variant="secondary" size="lg">
                Test Camera & Mic
              </Button>
            </Link>
            <Link href="/plans">
              <Button variant="outline" size="lg">
                View Passes
              </Button>
            </Link>
          </div>
        </div>
      </section>

      <ServiceReadinessBanner />

      <section className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader>
            <ShieldCheck className="mb-1 h-5 w-5 text-accent" />
            <CardTitle className="text-base">Trusted Age Assurance</CardTitle>
            <CardDescription>
              Third-party adult verification without storing raw identity documents.
            </CardDescription>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader>
            <Lock className="mb-1 h-5 w-5 text-accent" />
            <CardTitle className="text-base">Private SFU Routing</CardTitle>
            <CardDescription>
              LiveKit Cloud SFU keeps your direct network IP hidden from partners.
            </CardDescription>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader>
            <Timer className="mb-1 h-5 w-5 text-accent" />
            <CardTitle className="text-base">Fair Second-by-Second Billing</CardTitle>
            <CardDescription>
              Premium time pauses while waiting in queue and resumes across reconnects.
            </CardDescription>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader>
            <Video className="mb-1 h-5 w-5 text-accent" />
            <CardTitle className="text-base">Active Safety Controls</CardTitle>
            <CardDescription>
              Instant report, block, moderator room termination, and appeal review.
            </CardDescription>
          </CardHeader>
        </Card>
      </section>

      <section className="rounded-xl border border-charcoal-800 bg-charcoal-900/50 p-5 text-sm text-zinc-400">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <p className="font-medium text-zinc-200">
              Before joining a room, review our safety & privacy disclosures.
            </p>
            <p className="mt-1">
              Safety moderation is active; calls are never permanently recorded.
            </p>
          </div>
          <Link href="/safety">
            <Button variant="secondary" size="sm">
              Read Safety & Privacy
            </Button>
          </Link>
        </div>
      </section>
    </div>
  );
}

