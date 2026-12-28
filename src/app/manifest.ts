import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TILLWISE",
    short_name: "TILLWISE",
    description: "Your AI Business Operations Manager.",
    start_url: "/",
    display: "standalone",
    background_color: "#f1f3f9",
    theme_color: "#2036b4",
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/brand/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
