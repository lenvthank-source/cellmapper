/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        // Theme-aware semantic tokens backed by CSS variables (see index.css).
        app: 'rgb(var(--c-app) / <alpha-value>)',
        panel: 'rgb(var(--c-panel) / <alpha-value>)',
        raised: 'rgb(var(--c-raised) / <alpha-value>)',
        primary: 'rgb(var(--c-strong) / <alpha-value>)',
        secondary: 'rgb(var(--c-mid) / <alpha-value>)',
        tertiary: 'rgb(var(--c-soft) / <alpha-value>)',
        placeholder: 'rgb(var(--c-faint) / <alpha-value>)',
        line: 'rgb(var(--c-edge) / <alpha-value>)',
        line2: 'rgb(var(--c-edge2) / <alpha-value>)',
        wash: 'rgb(var(--c-wash) / <alpha-value>)',
        accent: 'rgb(var(--c-accent) / <alpha-value>)',
        'accent-text': 'rgb(var(--c-accent-text) / <alpha-value>)',
        signal: {
          400: '#38bdf8',
          500: '#0ea5e9',
          600: '#0284c7',
        },
      },
      boxShadow: {
        panel: '0 20px 50px -18px rgba(0, 0, 0, 0.7)',
        glow: '0 0 0 3px rgba(56, 189, 248, 0.18)',
      },
      keyframes: {
        'slide-in': {
          from: { transform: 'translateX(24px)', opacity: '0' },
          to: { transform: 'translateX(0)', opacity: '1' },
        },
        'fade-up': {
          from: { transform: 'translateY(8px)', opacity: '0' },
          to: { transform: 'translateY(0)', opacity: '1' },
        },
        'toast-in': {
          from: { transform: 'translateY(-10px)', opacity: '0' },
          to: { transform: 'translateY(0)', opacity: '1' },
        },
        'pulse-ring': {
          '0%': { transform: 'scale(0.7)', opacity: '0.8' },
          '100%': { transform: 'scale(1.8)', opacity: '0' },
        },
      },
      animation: {
        'slide-in': 'slide-in 0.24s ease-out',
        'fade-up': 'fade-up 0.2s ease-out',
        'toast-in': 'toast-in 0.2s ease-out',
        'pulse-ring': 'pulse-ring 1.8s ease-out infinite',
      },
    },
  },
  plugins: [],
};
