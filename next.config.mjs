/** @type {import('next').NextConfig} */
const cspHeader = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://xajdjydcurfaznqpidla.supabase.co",
  "connect-src 'self' https://xajdjydcurfaznqpidla.supabase.co wss://xajdjydcurfaznqpidla.supabase.co",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "upgrade-insecure-requests",
].join("; ");

const NOINDEX_HEADERS = [
  {
    key: "X-Robots-Tag",
    value: "noindex, nofollow, noarchive",
  },
];

const NOINDEX_ROUTE_SOURCES = [
  "/admin",
  "/admin/:path*",
  "/dashboard",
  "/dashboard/:path*",
  "/portal",
  "/portal/:path*",
  "/login",
  "/forgot-password",
  "/reset-password",
  "/privacy/data-request",
  "/api/:path*",
  "/r/:path*",
  "/review/:path*",
  "/dev/:path*",
  "/demo",
];

const nextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "xajdjydcurfaznqpidla.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
  async headers() {
    return [
      {
        // Global security headers applied to every route
        source: "/(.*)",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Content-Security-Policy",
            value: cspHeader,
          },
        ],
      },
      {
        // Override: allow camera on the admin QR scanner page only.
        // camera=() from the global rule above is superseded by this
        // more-specific route match in Next.js header resolution.
        source: "/admin/qr-scan",
        headers: [
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(), geolocation=()",
          },
        ],
      },
      ...NOINDEX_ROUTE_SOURCES.map((source) => ({
        source,
        headers: NOINDEX_HEADERS,
      })),
      // Prevent search engines from indexing Vercel Preview deployments
      ...(process.env.VERCEL_ENV === "preview"
        ? [
            {
              source: "/(.*)",
              headers: NOINDEX_HEADERS,
            },
          ]
        : []),
    ];
  },
};

export default nextConfig;