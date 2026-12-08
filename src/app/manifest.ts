import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FamilyBoard",
    short_name: "FamilyBoard",
    description:
      "Family calendar, smart home controls, shared todos, wiki, and assistant.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "any",
    // Android / Chromium launch screen uses background + icons until first paint.
    // iOS / installed phones get a short in-app logo splash (see PwaSplash).
    background_color: "#020617",
    theme_color: "#020617",
    categories: ["lifestyle", "productivity", "utilities"],
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Calendar",
        short_name: "Calendar",
        description: "Open today's family schedule",
        url: "/?tab=board&mobile=calendar",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Home controls",
        short_name: "Home",
        description: "Lights, thermostat, weather, and pets",
        url: "/?tab=board&mobile=home",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Todos",
        short_name: "Todos",
        description: "Open the family checklist",
        url: "/?tab=ai&view=todos",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Assistant",
        short_name: "AI",
        description: "Ask the family assistant",
        url: "/?tab=ai&view=chat",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
