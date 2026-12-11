import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Native/wasm bindings — must not be bundled by Turbopack (Slack chart PNGs).
  serverExternalPackages: ["@resvg/resvg-js", "unpdf"],
  // Keep platform binaries + chart fonts in the standalone Docker image.
  outputFileTracingIncludes: {
    "/*": [
      "./node_modules/@resvg/resvg-js/**/*",
      "./node_modules/@resvg/resvg-js-linux-x64-gnu/**/*",
      "./node_modules/@resvg/resvg-js-linux-x64-musl/**/*",
      "./node_modules/unpdf/**/*",
      "./public/fonts/**/*",
    ],
  },
  // Pretty OAuth / branding URLs → static HTML in public/familyboard/
  async rewrites() {
    return [
      { source: "/familyboard", destination: "/familyboard/index.html" },
      { source: "/familyboard/", destination: "/familyboard/index.html" },
      { source: "/about", destination: "/familyboard/index.html" },
      { source: "/about/", destination: "/familyboard/index.html" },
      {
        source: "/familyboard/privacy",
        destination: "/familyboard/privacy.html",
      },
      {
        source: "/familyboard/privacy/",
        destination: "/familyboard/privacy.html",
      },
      { source: "/familyboard/terms", destination: "/familyboard/terms.html" },
      { source: "/familyboard/terms/", destination: "/familyboard/terms.html" },
    ];
  },
};

export default nextConfig;
