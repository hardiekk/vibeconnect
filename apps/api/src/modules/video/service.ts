import { AccessToken, RoomServiceClient, WebhookReceiver } from 'livekit-server-sdk';
import type { AppConfig } from '../../config/env.js';

export class VideoService {
  private roomService: RoomServiceClient | null = null;
  private webhookReceiver: WebhookReceiver | null = null;

  constructor(private readonly config: AppConfig) {
    if (config.readiness.livekit) {
      const httpUrl = config.livekitUrl
        .replace(/^wss:\/\//, 'https://')
        .replace(/^ws:\/\//, 'http://');
      this.roomService = new RoomServiceClient(httpUrl, config.livekitApiKey, config.livekitApiSecret);
      this.webhookReceiver = new WebhookReceiver(config.livekitApiKey, config.livekitApiSecret);
    }
  }

  isConfigured(): boolean {
    return this.config.readiness.livekit;
  }

  async createRoomToken(params: {
    roomName: string;
    userId: string;
    displayName: string;
  }): Promise<{ token: string; livekitUrl: string; expiresInSeconds: number }> {
    if (!this.isConfigured()) {
      throw new Error('LIVEKIT_UNCONFIGURED');
    }

    const at = new AccessToken(this.config.livekitApiKey, this.config.livekitApiSecret, {
      identity: params.userId,
      name: params.displayName,
      ttl: this.config.livekitTokenTtlSeconds,
    });

    at.addGrant({
      room: params.roomName,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });

    const token = await at.toJwt();
    return {
      token,
      livekitUrl: this.config.livekitUrl,
      expiresInSeconds: this.config.livekitTokenTtlSeconds,
    };
  }

  async verifyWebhook(rawBody: string, authHeader: string | undefined) {
    if (!this.webhookReceiver) {
      throw new Error('LIVEKIT_UNCONFIGURED');
    }
    return this.webhookReceiver.receive(rawBody, authHeader);
  }

  async deleteRoomSafely(roomName: string): Promise<void> {
    if (!this.roomService) return;
    try {
      await this.roomService.deleteRoom(roomName);
    } catch {
      // Room may already be closed or not yet created in LiveKit
    }
  }
}

