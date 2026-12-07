import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        chart: {
          "1": "hsl(var(--chart-1))",
          "2": "hsl(var(--chart-2))",
          "3": "hsl(var(--chart-3))",
          "4": "hsl(var(--chart-4))",
          "5": "hsl(var(--chart-5))",
          "6": "hsl(var(--chart-6))",
          "7": "hsl(var(--chart-7))",
          "8": "hsl(var(--chart-8))",
          "9": "hsl(var(--chart-9))",
          "10": "hsl(var(--chart-10))",
        },
        subtle: "hsl(var(--subtle))",
        brand: {
          DEFAULT: "hsl(var(--brand))",
          foreground: "hsl(var(--brand-foreground))",
          soft: "hsl(var(--brand-soft))",
          border: "hsl(var(--brand-border))",
        },
        success: "hsl(var(--success))",
        warning: {
          DEFAULT: "hsl(var(--warning))",
          container: "hsl(var(--warning-container))",
          "on-container": "hsl(var(--on-warning-container))",
        },
        error: {
          container: "hsl(var(--error-container))",
          "on-container": "hsl(var(--on-error-container))",
        },
        info: "hsl(var(--info))",
      },
      borderRadius: {
        xl: "calc(var(--radius) + 8px)",
        lg: "calc(var(--radius) + 4px)",
        md: "var(--radius)",
        sm: "calc(var(--radius) - 4px)",
      },
      fontFamily: {
        sans: ["var(--font-geist-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-geist-mono)", "ui-monospace", "monospace"],
      },
      fontSize: {
        "display": ["2.25rem", { lineHeight: "2.75rem", letterSpacing: "-0.047rem", fontWeight: "700" }],
        "display-mobile": ["1.875rem", { lineHeight: "2.25rem", letterSpacing: "-0.031rem", fontWeight: "700" }],
        "headline": ["1.375rem", { lineHeight: "1.75rem", letterSpacing: "-0.016rem", fontWeight: "600" }],
        "headline-sm": ["1.125rem", { lineHeight: "1.5rem", letterSpacing: "-0.0125rem", fontWeight: "600" }],
        "title": ["1rem", { lineHeight: "1.375rem", letterSpacing: "-0.006rem", fontWeight: "600" }],
        "title-sm": ["0.875rem", { lineHeight: "1.25rem", fontWeight: "600" }],
        "label": ["0.75rem", { lineHeight: "1rem", fontWeight: "500" }],
        "label-sm": ["0.6875rem", { lineHeight: "0.875rem", fontWeight: "500" }],
      },
      height: {
        "bottom-nav": "var(--bottom-nav-height)",
      },
      keyframes: {
        "agent-pulse": {
          "0%, 100%": { transform: "scale(1)" },
          "50%": { transform: "scale(1.04)" },
        },
      },
      animation: {
        "agent-pulse":
          "agent-pulse 3s ease-in-out infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};
export default config;
