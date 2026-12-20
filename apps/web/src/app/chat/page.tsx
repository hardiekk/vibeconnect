import { VideoWorkspace } from '@/components/chat/video-workspace';
import { ServiceReadinessBanner } from '@/components/layout/config-guard';

export default function ChatPage() {
  return (
    <div className="space-y-5">
      <ServiceReadinessBanner requireService="livekit" />
      <VideoWorkspace />
    </div>
  );
}

