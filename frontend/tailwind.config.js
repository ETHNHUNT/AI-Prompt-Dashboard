/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,jsx}',
    '/Users/vipinnandal/Desktop/Claude Code/AI Prompt Dashboard/frontend/index.html',
    '/Users/vipinnandal/Desktop/Claude Code/AI Prompt Dashboard/frontend/src/**/*.{js,jsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Syne"', 'sans-serif'],
        body: ['"DM Sans"', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
      colors: {
        ink: {
          900: '#0a0a0f',
          800: '#111118',
          700: '#1a1a24',
          600: '#242432',
          500: '#32324a',
        },
        acid: {
          DEFAULT: '#c8ff00',
          dim: '#a3cc00',
        },
        ember: '#ff4d1c',
        mist: '#8888aa',
      },
      animation: {
        'fade-up': 'fadeUp 0.4s ease forwards',
        'pulse-slow': 'pulse 3s ease-in-out infinite',
        'scan': 'scan 2s linear infinite',
      },
      keyframes: {
        fadeUp: {
          from: { opacity: 0, transform: 'translateY(12px)' },
          to:   { opacity: 1, transform: 'translateY(0)' },
        },
        scan: {
          '0%':   { backgroundPosition: '0% 0%' },
          '100%': { backgroundPosition: '0% 100%' },
        }
      }
    }
  },
  plugins: []
}
