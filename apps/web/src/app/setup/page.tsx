'use client';

import { Camera, Mic, MicOff, Video, VideoOff } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/input';

export default function SetupPage() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [permissionState, setPermissionState] = useState<'idle' | 'granted' | 'denied' | 'unavailable'>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedVideoId, setSelectedVideoId] = useState('');
  const [selectedAudioId, setSelectedAudioId] = useState('');
  const [camEnabled, setCamEnabled] = useState(true);
  const [micEnabled, setMicEnabled] = useState(true);

  function stopTracks() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }

  useEffect(() => {
    return () => stopTracks();
  }, []);

  async function requestDevices(videoId?: string, audioId?: string) {
    setErrorMessage(null);
    stopTracks();

    if (!navigator.mediaDevices?.getUserMedia) {
      setPermissionState('unavailable');
      setErrorMessage('Media devices API is unavailable in this browser or non-HTTPS context.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoId ? { deviceId: { exact: videoId } } : true,
        audio: audioId ? { deviceId: { exact: audioId } } : true,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }

      const all = await navigator.mediaDevices.enumerateDevices();
      const cams = all.filter((d) => d.kind === 'videoinput');
      const mics = all.filter((d) => d.kind === 'audioinput');
      setVideoDevices(cams);
      setAudioDevices(mics);
      if (!selectedVideoId && cams[0]) setSelectedVideoId(cams[0].deviceId);
      if (!selectedAudioId && mics[0]) setSelectedAudioId(mics[0].deviceId);

      setPermissionState('granted');
      setCamEnabled(true);
      setMicEnabled(true);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setPermissionState('denied');
        setErrorMessage(
          'Camera or microphone permission was denied. Enable permissions in your browser site settings and retry.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setPermissionState('unavailable');
        setErrorMessage('No working camera or microphone was detected on this device.');
      } else {
        setPermissionState('unavailable');
        setErrorMessage(err instanceof Error ? err.message : 'Unable to initialize media devices.');
      }
    }
  }

  function toggleCam() {
    if (!streamRef.current) return;
    const next = !camEnabled;
    streamRef.current.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    setCamEnabled(next);
  }

  function toggleMic() {
    if (!streamRef.current) return;
    const next = !micEnabled;
    streamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setMicEnabled(next);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Camera & Microphone Setup</CardTitle>
            <Badge
              variant={
                permissionState === 'granted'
                  ? 'accent'
                  : permissionState === 'denied'
                    ? 'danger'
                    : 'neutral'
              }
            >
              {permissionState === 'idle' ? 'Waiting for interaction' : permissionState}
            </Badge>
          </div>
          <CardDescription>
            Your camera never activates automatically. Click below to grant permission and verify
            your devices before joining a conversation.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {errorMessage && <Alert variant="danger">{errorMessage}</Alert>}

          <div className="relative aspect-video overflow-hidden rounded-xl border border-charcoal-800 bg-charcoal-950 flex items-center justify-center">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`h-full w-full object-cover -scale-x-100 ${
                permissionState === 'granted' && camEnabled ? 'block' : 'hidden'
              }`}
            />
            {permissionState !== 'granted' || !camEnabled ? (
              <div className="text-center space-y-2 p-4">
                <Camera className="mx-auto h-8 w-8 text-zinc-500" />
                <p className="text-sm text-zinc-400">
                  {permissionState === 'granted'
                    ? 'Camera preview paused'
                    : 'Click "Enable Camera & Mic" to preview'}
                </p>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => requestDevices(selectedVideoId, selectedAudioId)}>
              <Camera className="h-4 w-4" />
              {permissionState === 'granted' ? 'Restart Preview' : 'Enable Camera & Mic'}
            </Button>

            {permissionState === 'granted' && (
              <>
                <Button variant="secondary" onClick={toggleCam} aria-label="Toggle camera">
                  {camEnabled ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
                  {camEnabled ? 'Camera On' : 'Camera Off'}
                </Button>
                <Button variant="secondary" onClick={toggleMic} aria-label="Toggle microphone">
                  {micEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                  {micEnabled ? 'Mic On' : 'Mic Off'}
                </Button>
                <Button variant="outline" onClick={stopTracks}>
                  Stop Preview
                </Button>
              </>
            )}
          </div>

          {(videoDevices.length > 0 || audioDevices.length > 0) && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="cam-select" className="text-xs font-medium text-zinc-400">
                  Camera
                </label>
                <Select
                  id="cam-select"
                  value={selectedVideoId}
                  onChange={(e) => {
                    setSelectedVideoId(e.target.value);
                    void requestDevices(e.target.value, selectedAudioId);
                  }}
                >
                  {videoDevices.map((d, idx) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `Camera ${idx + 1}`}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="mic-select" className="text-xs font-medium text-zinc-400">
                  Microphone
                </label>
                <Select
                  id="mic-select"
                  value={selectedAudioId}
                  onChange={(e) => {
                    setSelectedAudioId(e.target.value);
                    void requestDevices(selectedVideoId, e.target.value);
                  }}
                >
                  {audioDevices.map((d, idx) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `Microphone ${idx + 1}`}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          )}

          <div className="flex justify-end border-t border-charcoal-800 pt-4">
            <Link href="/chat" onClick={stopTracks}>
              <Button>Continue to Video Chat</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

