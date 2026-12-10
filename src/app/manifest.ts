import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Yojis'u Hub",
    short_name: "Yojis'u",
    description: "Tableau de bord interne de Yojis'u",
    start_url: "/",
    display: "standalone",
    background_color: "#12110e",
    theme_color: "#12110e",
    lang: "fr",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
