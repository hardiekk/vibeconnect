import type { NextConfig } from 'next';

const apiOrigin = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
const socketOrigin = process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:4000';
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const livekitUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL || '';

const connectSources = [
  "'self'",
  apiOrigin,
  socketOrigin,
  socketOrigin.replace(/^http/, 'ws'),
  supabaseUrl,
  livekitUrl,
  livekitUrl.replace(/^wss:/, 'https:'),
  'https://api.razorpay.com',
  'https://lumberjack.razorpay.com',
]
  .filter(Boolean)
  .join(' ');

const cspHeader = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://checkout.razorpay.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src ${connectSources}`,
  "frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com",
  "media-src 'self' blob:",
  "frame-ancestors 'none'",
].join('; ');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@vibeconnect/shared'],
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Content-Security-Policy', value: cspHeader },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(self), geolocation=()',
          },
        ],
      },
    ];
  },
};

export default nextConfig;

