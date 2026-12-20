'use client';

import {
  GENDER_PREFERENCE_OPTIONS,
  REPORT_CATEGORIES,
  SUPPORTED_COUNTRIES,
  SUPPORTED_LANGUAGES,
  type GenderPreference,
  type ReportCategory,
} from '@vibeconnect/shared';
import {
  Room,
  RoomEvent,
  Track,
  type RemoteParticipant,
  type RemoteTrack,
} from 'livekit-client';
import {
  Ban,
  Camera,
  Flag,
  Mic,
  MicOff,
  Play,
  SkipForward,
  Sparkles,
  Square,
  Timer,
  Video,
  VideoOff,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { createMatchmakingSocket } from '@/lib/socket';
import { getAccessToken } from '@/lib/supabase';
import { formatDuration } from '@/lib/utils';

type WorkspaceStatus =
  | 'idle'
  | 'requesting_media'
  | 'searching'
  | 'connecting_room'
  | 'connected'
  | 'error';

interface PartnerInfo {
  id: string;
  displayName: string;
  country: string;
  preferredLanguage: string;
  interests: string[];
}

interface PremiumSummary {
  hasPremiumAccess: boolean;
  remainingSeconds: number | null;
  hasMonthlyPass: boolean;
  monthlyExpiresAt: string | null;
}

export function VideoWorkspace() {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const roomRef = useRef<Room | null>(null);
  const socketRef = useRef<Socket | null>(null);

  const [status, setStatus] = useState<WorkspaceStatus>('idle');
  const [statusDetail, setStatusDetail] = useState<string>('Ready. Enable camera when you click Start.');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warningMsg, setWarningMsg] = useState<string | null>(null);

  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [mediaReady, setMediaReady] = useState(false);

  // Match & session state
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [partner, setPartner] = useState<PartnerInfo | null>(null);

  // Premium & Filters
  const [premium, setPremium] = useState<PremiumSummary>({
    hasPremiumAccess: false,
    remainingSeconds: 0,
    hasMonthlyPass: false,
    monthlyExpiresAt: null,
  });
  const [mode, setMode] = useState<'free' | 'premium'>('free');
  const [language, setLanguage] = useState<string>('ANY');
  const [country, setCountry] = useState<string>('ANY');
  const [genderPreference, setGenderPreference] = useState<GenderPreference>('any');
  const [interestsText, setInterestsText] = useState('');

  // Report dialog state
  const [reportOpen, setReportOpen] = useState(false);
  const [reportCategory, setReportCategory] = useState<ReportCategory>('harassment');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  const cleanupLiveKitRoom = useCallback(async () => {
    if (roomRef.current) {
      try {
        await roomRef.current.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      roomRef.current = null;
    }
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
  }, []);

  const stopAllMediaTracks = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    setMediaReady(false);
  }, []);

  const connectToLiveKitRoom = useCallback(
    async (sid: string) => {
      setStatus('connecting_room');
      setStatusDetail('Establishing encrypted SFU video connection...');

      const tokenRes = await apiFetch<{
        token: string;
        livekitUrl: string;
        roomName: string;
      }>('/api/video/token', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sid }),
      });

      await cleanupLiveKitRoom();
      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
      });
      roomRef.current = room;

      const attachTrack = (track: RemoteTrack) => {
        if (track.kind === Track.Kind.Video && remoteVideoRef.current) {
          track.attach(remoteVideoRef.current);
        } else if (track.kind === Track.Kind.Audio && remoteAudioRef.current) {
          track.attach(remoteAudioRef.current);
        }
      };

      room.on(RoomEvent.TrackSubscribed, (track) => {
        attachTrack(track);
      });

      room.on(RoomEvent.ParticipantConnected, (_participant: RemoteParticipant) => {
        setStatus('connected');
        setStatusDetail('Connected via managed SFU');
      });

      room.on(RoomEvent.Disconnected, () => {
        setStatus('idle');
        setPartner(null);
        setSessionId(null);
        setStatusDetail('Disconnected from video room.');
      });

      await room.connect(tokenRes.livekitUrl, tokenRes.token);

      if (localStreamRef.current) {
        const videoTrack = localStreamRef.current.getVideoTracks()[0];
        const audioTrack = localStreamRef.current.getAudioTracks()[0];
        if (videoTrack) {
          await room.localParticipant.publishTrack(videoTrack);
        }
        if (audioTrack) {
          await room.localParticipant.publishTrack(audioTrack);
        }
      }

      socketRef.current?.emit('session:media-ready', { sessionId: sid });
      setStatus('connected');
      setStatusDetail('Connected');
    },
    [cleanupLiveKitRoom]
  );

  // Initialize authenticated Socket.IO and fetch initial profile/entitlements
  useEffect(() => {
    let mounted = true;

    async function init() {
      try {
        const profileRes = await apiFetch<{
          premium: PremiumSummary;
          eligibility: { eligible: boolean; reason?: string };
        }>('/api/profile');
        if (!mounted) return;
        setPremium(profileRes.premium);
        if (!profileRes.eligibility.eligible && profileRes.eligibility.reason) {
          setErrorMsg(profileRes.eligibility.reason);
        }

        const token = await getAccessToken();
        if (!token || !mounted) return;

        const socket = createMatchmakingSocket(token);
        socketRef.current = socket;

        socket.on('state:sync', (payload: { premium?: PremiumSummary }) => {
          if (payload?.premium) setPremium(payload.premium);
        });

        socket.on('queue:waiting', () => {
          setStatus('searching');
          setStatusDetail('Waiting for an eligible compatible match...');
        });

        socket.on(
          'match:found',
          async (payload: { sessionId: string; partner: PartnerInfo }) => {
            setSessionId(payload.sessionId);
            setPartner(payload.partner);
            try {
              await connectToLiveKitRoom(payload.sessionId);
            } catch (err) {
              setStatus('error');
              setErrorMsg(
                err instanceof Error ? err.message : 'Unable to establish LiveKit video connection.'
              );
              socket.emit('session:stop', { sessionId: payload.sessionId });
            }
          }
        );

        socket.on('premium:time-update', (payload: { remainingSeconds: number | null }) => {
          setPremium((prev) => ({
            ...prev,
            remainingSeconds: payload.remainingSeconds,
          }));
        });

        socket.on('premium:low-time-warning', (payload: { remainingSeconds: number }) => {
          setWarningMsg(
            `Low premium time: ${formatDuration(payload.remainingSeconds)} remaining. After expiry you can continue in Free random mode.`
          );
        });

        socket.on('premium:expired', (payload: { message: string }) => {
          setWarningMsg(payload.message);
          setMode('free');
        });

        socket.on(
          'session:ended',
          async (payload: { reason?: string; premium?: PremiumSummary }) => {
            await cleanupLiveKitRoom();
            setSessionId(null);
            setPartner(null);
            if (payload.premium) setPremium(payload.premium);
            setStatus('idle');
            setStatusDetail(`Conversation ended (${payload.reason ?? 'closed'}).`);
          }
        );

        socket.on('connect_error', (err) => {
          setErrorMsg(`Realtime connection error: ${err.message}`);
        });
      } catch (err) {
        if (mounted) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Sign in with a verified adult account to start.'
          );
        }
      }
    }

    void init();

    return () => {
      mounted = false;
      void cleanupLiveKitRoom();
      stopAllMediaTracks();
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [cleanupLiveKitRoom, connectToLiveKitRoom, stopAllMediaTracks]);

  // Client-side smooth 1-second interpolation ONLY while connected in premium mode
  useEffect(() => {
    if (status !== 'connected' || mode !== 'premium' || premium.hasMonthlyPass) return;
    const timer = setInterval(() => {
      setPremium((prev) => {
        if (prev.remainingSeconds === null || prev.remainingSeconds <= 0) return prev;
        return { ...prev, remainingSeconds: prev.remainingSeconds - 1 };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [status, mode, premium.hasMonthlyPass]);

  async function ensureCameraAndMic(): Promise<boolean> {
    if (localStreamRef.current) return true;
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Camera/microphone access is not supported in this browser.');
      return false;
    }

    setStatus('requesting_media');
    setStatusDetail('Requesting camera and microphone permission...');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      setMediaReady(true);
      setCamEnabled(true);
      setMicEnabled(true);
      return true;
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      setStatus('error');
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMsg(
          'Camera/microphone permission denied. Please allow access in your browser settings before matching.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setErrorMsg('No camera or microphone found. Connect a device and try again.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start camera.');
      }
      return false;
    }
  }

  function joinQueue() {
    if (!socketRef.current) {
      setErrorMsg('Realtime matchmaking socket is not connected. Check authentication.');
      return;
    }
    const interests = interestsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5);

    socketRef.current.emit(
      'queue:join',
      {
        mode,
        language: mode === 'premium' && language !== 'ANY' ? language : undefined,
        country: mode === 'premium' && country !== 'ANY' ? country : undefined,
        genderPreference: mode === 'premium' ? genderPreference : 'any',
        interests: mode === 'premium' ? interests : [],
      },
      (ack: { ok: boolean; error?: string }) => {
        if (!ack?.ok) {
          setStatus('error');
          setErrorMsg(ack?.error ?? 'Could not join matchmaking queue.');
        }
      }
    );
  }

  async function handleStart() {
    setErrorMsg(null);
    const ok = await ensureCameraAndMic();
    if (!ok) return;
    joinQueue();
  }

  async function handleNext() {
    setErrorMsg(null);
    if (sessionId) {
      socketRef.current?.emit('session:next', { sessionId });
    }
    await cleanupLiveKitRoom();
    setSessionId(null);
    setPartner(null);
    joinQueue();
  }

  async function handleStop() {
    if (sessionId) {
      socketRef.current?.emit('session:stop', { sessionId });
    } else {
      socketRef.current?.emit('queue:leave');
    }
    await cleanupLiveKitRoom();
    stopAllMediaTracks();
    setSessionId(null);
    setPartner(null);
    setStatus('idle');
    setStatusDetail('Stopped. Camera and microphone tracks released.');
  }

  function handleToggleMic() {
    if (!localStreamRef.current) return;
    const next = !micEnabled;
    localStreamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    roomRef.current?.localParticipant.setMicrophoneEnabled(next);
    setMicEnabled(next);
  }

  function handleToggleCam() {
    if (!localStreamRef.current) return;
    const next = !camEnabled;
    localStreamRef.current.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    roomRef.current?.localParticipant.setCameraEnabled(next);
    setCamEnabled(next);
  }

  async function handleBlockPartner() {
    if (!partner) return;
    try {
      await apiFetch('/api/blocks', {
        method: 'POST',
        body: JSON.stringify({
          blockedUserId: partner.id,
          reason: 'Blocked during video chat',
        }),
      });
      await cleanupLiveKitRoom();
      setSessionId(null);
      setPartner(null);
      setStatus('idle');
      setStatusDetail('User blocked and disconnected. They will never be matched with you again.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to block user.');
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!partner) return;
    setSubmittingReport(true);
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: sessionId ?? undefined,
          reportedUserId: partner.id,
          category: reportCategory,
          details: reportDetails,
        }),
      });
      setReportOpen(false);
      setReportDetails('');
      await cleanupLiveKitRoom();
      setSessionId(null);
      setPartner(null);
      setStatus('idle');
      setStatusDetail('Report submitted to moderation team. Partner has been blocked.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Report submission failed.');
    } finally {
      setSubmittingReport(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Status & Remaining Time Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-charcoal-800 bg-charcoal-900 p-4">
        <div className="flex items-center gap-3">
          <Badge
            variant={
              status === 'connected'
                ? 'accent'
                : status === 'searching' || status === 'connecting_room'
                  ? 'warning'
                  : status === 'error'
                    ? 'danger'
                    : 'neutral'
            }
          >
            {status.replace('_', ' ')}
          </Badge>
          <span className="text-sm text-zinc-300">{statusDetail}</span>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 rounded-lg border border-charcoal-700 bg-charcoal-950 px-3 py-1.5 text-sm">
            <Timer className="h-4 w-4 text-accent" />
            <span className="text-zinc-400">Premium Time:</span>
            <span className="font-mono font-semibold text-white">
              {premium.hasMonthlyPass
                ? '30-Day Pass'
                : formatDuration(premium.remainingSeconds ?? 0)}
            </span>
          </div>
          {!premium.hasPremiumAccess && (
            <Link href="/plans">
              <Button size="sm" variant="secondary">
                <Sparkles className="h-3.5 w-3.5 text-accent" />
                Get Pass
              </Button>
            </Link>
          )}
        </div>
      </div>

      {errorMsg && <Alert variant="danger">{errorMsg}</Alert>}
      {warningMsg && <Alert variant="warning">{warningMsg}</Alert>}

      {/* Video Grid */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Remote Video (2/3 width on desktop) */}
        <div className="lg:col-span-2 relative aspect-video overflow-hidden rounded-2xl border border-charcoal-800 bg-charcoal-900 flex items-center justify-center">
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className={`h-full w-full object-cover ${partner ? 'block' : 'hidden'}`}
          />
          <audio ref={remoteAudioRef} autoPlay />

          {partner ? (
            <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-lg bg-charcoal-950/80 px-3 py-1.5 text-xs text-zinc-200 backdrop-blur">
              <span className="font-semibold">{partner.displayName}</span>
              <span className="text-zinc-400">· {partner.country}</span>
              <span className="text-zinc-400">· {partner.preferredLanguage.toUpperCase()}</span>
            </div>
          ) : (
            <div className="p-6 text-center space-y-2">
              <Video className="mx-auto h-10 w-10 text-zinc-600" />
              <p className="text-sm font-medium text-zinc-300">
                {status === 'searching'
                  ? 'Finding an eligible verified partner...'
                  : 'Remote participant video will appear here'}
              </p>
              <p className="text-xs text-zinc-500">
                Safety moderation is disclosed & active. Calls are never permanently recorded.
              </p>
            </div>
          )}
        </div>

        {/* Local Preview + Controls + Preferences */}
        <div className="space-y-4">
          <div className="relative aspect-video overflow-hidden rounded-2xl border border-charcoal-800 bg-charcoal-900 flex items-center justify-center">
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={`h-full w-full object-cover -scale-x-100 ${
                mediaReady && camEnabled ? 'block' : 'hidden'
              }`}
            />
            {(!mediaReady || !camEnabled) && (
              <div className="text-center space-y-1.5 p-4">
                <Camera className="mx-auto h-6 w-6 text-zinc-500" />
                <p className="text-xs text-zinc-400">
                  {mediaReady ? 'Camera muted' : 'Local camera off until Start'}
                </p>
              </div>
            )}
            <span className="absolute top-2.5 left-2.5 rounded bg-charcoal-950/80 px-2 py-0.5 text-[11px] text-zinc-300">
              You
            </span>
          </div>

          {/* Primary Action Controls */}
          <Card>
            <CardContent className="p-4 space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <Button
                  onClick={handleStart}
                  disabled={status === 'searching' || status === 'connected' || status === 'connecting_room'}
                  aria-label="Start matching"
                >
                  <Play className="h-4 w-4" />
                  Start
                </Button>
                <Button
                  variant="secondary"
                  onClick={handleNext}
                  disabled={status !== 'connected' && status !== 'searching'}
                  aria-label="Next match"
                >
                  <SkipForward className="h-4 w-4" />
                  Next
                </Button>
                <Button
                  variant="destructive"
                  onClick={handleStop}
                  disabled={status === 'idle' && !mediaReady}
                  aria-label="Stop video chat"
                >
                  <Square className="h-4 w-4" />
                  Stop
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  onClick={handleToggleMic}
                  disabled={!mediaReady}
                  aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
                >
                  {micEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4 text-red-400" />}
                  {micEnabled ? 'Mute' : 'Unmute'}
                </Button>
                <Button
                  variant="outline"
                  onClick={handleToggleCam}
                  disabled={!mediaReady}
                  aria-label={camEnabled ? 'Turn camera off' : 'Turn camera on'}
                >
                  {camEnabled ? (
                    <Video className="h-4 w-4" />
                  ) : (
                    <VideoOff className="h-4 w-4 text-red-400" />
                  )}
                  {camEnabled ? 'Cam On' : 'Cam Off'}
                </Button>
              </div>

              {partner && (
                <div className="grid grid-cols-2 gap-2 border-t border-charcoal-800 pt-3">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setReportOpen(true)}
                    className="border-red-500/40 text-red-300 hover:bg-red-500/10"
                  >
                    <Flag className="h-3.5 w-3.5" />
                    Report
                  </Button>
                  <Button variant="outline" size="sm" onClick={handleBlockPartner}>
                    <Ban className="h-3.5 w-3.5" />
                    Block
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Matching Mode & Optional Premium Preferences */}
          <Card>
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-sm">Matching Preferences</CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-2 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMode('free')}
                  className={`rounded-lg border py-2 font-medium transition-colors ${
                    mode === 'free'
                      ? 'border-accent bg-accent-soft text-teal-200'
                      : 'border-charcoal-700 bg-charcoal-950 text-zinc-400'
                  }`}
                >
                  Free Random
                </button>
                <button
                  type="button"
                  disabled={!premium.hasPremiumAccess}
                  onClick={() => setMode('premium')}
                  className={`rounded-lg border py-2 font-medium transition-colors disabled:opacity-40 ${
                    mode === 'premium'
                      ? 'border-accent bg-accent-soft text-teal-200'
                      : 'border-charcoal-700 bg-charcoal-950 text-zinc-400'
                  }`}
                >
                  Premium Filters
                </button>
              </div>

              {mode === 'premium' && (
                <div className="space-y-2.5 pt-1">
                  <div>
                    <label htmlFor="pref-gender" className="mb-1 block text-zinc-400">
                      Consensual Adult Preference
                    </label>
                    <Select
                      id="pref-gender"
                      value={genderPreference}
                      onChange={(e) => setGenderPreference(e.target.value as GenderPreference)}
                    >
                      {GENDER_PREFERENCE_OPTIONS.map((g) => (
                        <option key={g} value={g}>
                          {g.replace('_', ' ')}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="pref-lang" className="mb-1 block text-zinc-400">
                        Language
                      </label>
                      <Select
                        id="pref-lang"
                        value={language}
                        onChange={(e) => setLanguage(e.target.value)}
                      >
                        <option value="ANY">Any</option>
                        {SUPPORTED_LANGUAGES.map((l) => (
                          <option key={l} value={l}>
                            {l.toUpperCase()}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label htmlFor="pref-country" className="mb-1 block text-zinc-400">
                        Country
                      </label>
                      <Select
                        id="pref-country"
                        value={country}
                        onChange={(e) => setCountry(e.target.value)}
                      >
                        {SUPPORTED_COUNTRIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="pref-interests" className="mb-1 block text-zinc-400">
                      Interests (comma-separated)
                    </label>
                    <Input
                      id="pref-interests"
                      value={interestsText}
                      onChange={(e) => setInterestsText(e.target.value)}
                      placeholder="music, travel, tech"
                    />
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    Preferences are optional and mutually matched where available; specific
                    genders or countries are not guaranteed online at all times. Time is debited
                    only while connected in a premium session.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Report Modal */}
      {reportOpen && partner && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <Card className="w-full max-w-md">
            <CardHeader>
              <CardTitle id="report-title">Report Participant</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmitReport} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="rep-cat" className="text-xs font-medium text-zinc-300">
                    Category
                  </label>
                  <Select
                    id="rep-cat"
                    value={reportCategory}
                    onChange={(e) => setReportCategory(e.target.value as ReportCategory)}
                  >
                    {REPORT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="rep-details" className="text-xs font-medium text-zinc-300">
                    Details for Human Moderation Review
                  </label>
                  <Textarea
                    id="rep-details"
                    required
                    minLength={5}
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder="Describe what happened..."
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => setReportOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="destructive" disabled={submittingReport}>
                    {submittingReport ? 'Submitting...' : 'Submit Report & Disconnect'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

