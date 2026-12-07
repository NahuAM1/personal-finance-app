import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import withSerwistInit from '@serwist/next';

// Versions the precached offline page so a new deploy replaces the old copy.
const revision =
  process.env.VERCEL_GIT_COMMIT_SHA ||
  spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf-8' }).stdout?.trim() ||
  randomUUID();

const withSerwist = withSerwistInit({
  swSrc: 'app/sw.ts',
  swDest: 'public/sw.js',
  additionalPrecacheEntries: [{ url: '/~offline', revision }],
  // The service worker only runs in production builds, so `npm run dev` keeps hot reload intact.
  disable: process.env.NODE_ENV === 'development',
  // Never reload when the connection comes back: it would drop a movement being typed.
  reloadOnOnline: false,
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  webpack: (config, { isServer }) => {
    if (isServer) {
      config.externals.push(
        { 'ws': 'commonjs ws' },
        { 'bufferutil': 'commonjs bufferutil' },
        { 'utf-8-validate': 'commonjs utf-8-validate' },
      );
    }
    return config;
  },
}

export default withSerwist(nextConfig)
