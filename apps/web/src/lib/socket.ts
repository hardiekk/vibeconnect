'use client';

import { io, type Socket } from 'socket.io-client';

export const SOCKET_BASE_URL =
  process.env.NEXT_PUBLIC_SOCKET_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:4000';

export function createMatchmakingSocket(accessToken: string): Socket {
  return io(SOCKET_BASE_URL, {
    auth: { token: accessToken },
    transports: ['websocket', 'polling'],
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: 5,
  });
}

