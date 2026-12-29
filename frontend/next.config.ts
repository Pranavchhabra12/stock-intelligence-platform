import type { NextConfig } from "next";

// The browser talks to /api/* on this site; Next forwards it to the FastAPI backend.
// That keeps the backend URL in one place and avoids cross-origin requests.
const apiUrl = (process.env.API_URL ?? "http://localhost:8000").replace(/\/$/, "");

// What a page may load. Next's own start-up scripts are inline, so scripts can't be limited to files,
// but nothing may come from, or be sent to, another site.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${process.env.NODE_ENV === "development" ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The share-card images read their fonts from disk at request time.
  outputFileTracingIncludes: {
    "/opengraph-image": ["./src/og/fonts/*.woff"],
    "/stocks/[ticker]/opengraph-image": ["./src/og/fonts/*.woff"],
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiUrl}/:path*` }];
  },
  async headers() {
    return [
      {
        // The API's own /docs page loads its interface from a CDN, so it is left out here.
        source: "/((?!api/).*)",
        headers: [{ key: "Content-Security-Policy", value: csp }],
      },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Strict-Transport-Security", value: "max-age=63072000" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
