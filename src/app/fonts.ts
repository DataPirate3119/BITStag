import localFont from "next/font/local";

export const display = localFont({
  src: "../fonts/bricolage-grotesque-wght.woff2",
  variable: "--font-display",
  weight: "200 800",
  display: "swap",
});

export const body = localFont({
  src: [
    { path: "../fonts/atkinson-hyperlegible-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../fonts/atkinson-hyperlegible-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-body",
  display: "swap",
});
