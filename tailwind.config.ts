import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: '#133A2D',
          dark: '#0E2B21',
        },
        bg: '#EEE5D9',
        accent: '#744339',
        ink: '#2C2E29',
        surface: '#F7F2EA',
        error: '#B42318',
        'brick-light': '#C9877A',
      },
      fontFamily: {
        sans: ['FiraGO', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      borderRadius: {
        card: '16px',
        sheet: '24px',
      },
      minHeight: {
        tap: '44px',
      },
      minWidth: {
        tap: '44px',
      },
      maxWidth: {
        phone: '430px',
      },
      boxShadow: {
        card: '0 8px 24px rgba(44, 46, 41, 0.12)',
        frame: '0 24px 60px rgba(44, 46, 41, 0.28)',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        'slide-up': {
          from: { opacity: '0', transform: 'translateY(12px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 200ms ease-out both',
        'slide-up': 'slide-up 240ms ease-out both',
      },
    },
  },
  plugins: [],
}

export default config
