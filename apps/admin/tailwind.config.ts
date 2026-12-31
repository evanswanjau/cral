import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

// Real values from the CRAL Design System v2 brand doc — see
// packages/ui/src/tokens.ts, which is the canonical copy of these.
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: ["class"],
  theme: {
    extend: {
      // shadcn/ui's semantic colours (2026-12-14), as CSS variables set in
      // index.css to the Portal list spec's values. Components in
      // src/components/ui read these; the brand colours below stay for
      // everything else.
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: { DEFAULT: "hsl(var(--primary))", foreground: "hsl(var(--primary-foreground))" },
        secondary: { DEFAULT: "hsl(var(--secondary))", foreground: "hsl(var(--secondary-foreground))" },
        destructive: { DEFAULT: "hsl(var(--destructive))", foreground: "hsl(var(--destructive-foreground))" },
        muted: { DEFAULT: "hsl(var(--muted))", foreground: "hsl(var(--muted-foreground))" },
        accent: { DEFAULT: "hsl(var(--accent))", foreground: "hsl(var(--accent-foreground))" },
        popover: { DEFAULT: "hsl(var(--popover))", foreground: "hsl(var(--popover-foreground))" },
        card: { DEFAULT: "hsl(var(--card))", foreground: "hsl(var(--card-foreground))" },
        ink: "#0B0F1A",
        "cruz-blue": {
          DEFAULT: "#0F23A8",
          50: "#EDEFFC",
          100: "#DCE1FA",
          200: "#B6C0F4",
          400: "#5B6FE0",
          600: "#0F23A8",
          700: "#0B1B85",
          900: "#060F5E",
        },
        "cruz-red": "#D81E32",
        boost: "#B5179F",
        paper: "#FBF8F2",
        neutral: {
          canvas: "#FAFBFC",
          50: "#F8F9FB",
          100: "#F1F3F6",
          200: "#E4E7EC",
          300: "#CDD2DA",
          400: "#A7AEBB",
          500: "#838C9B",
          600: "#5A6373",
          700: "#333B4A",
          900: "#0B0F1A",
        },
        status: {
          "pending-core": "#C77400",
          "pending-tint": "#FFF3DB",
          "pending-border": "#F5D9A3",
          "pending-text": "#8A5200",
          "review-core": "#0B7BC1",
          "review-tint": "#E1F1FA",
          "review-border": "#A9D6EE",
          "review-text": "#075D93",
          "verified-core": "#0B8A5B",
          "verified-tint": "#DDF3E9",
          "verified-border": "#A8DEC7",
          "verified-text": "#076945",
          "rejected-core": "#D81E32",
          "rejected-tint": "#FDE7EA",
          "rejected-border": "#F7BDC5",
          "rejected-text": "#A50E22",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      fontFamily: {
        display: ['"Archivo"', "sans-serif"],
        sans: ['"Instrument Sans"', "-apple-system", "BlinkMacSystemFont", "sans-serif"],
        mono: ['"IBM Plex Mono"', '"SFMono-Regular"', "Consolas", "monospace"],
      },
    },
  },
  plugins: [animate],
} satisfies Config;
