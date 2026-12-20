import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['class'],
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        charcoal: {
          950: '#0B0D11',
          900: '#11141A',
          850: '#161A22',
          800: '#1D222D',
          700: '#2A3140',
        },
        accent: {
          DEFAULT: '#14B8A6',
          hover: '#0D9488',
          soft: 'rgba(20, 184, 166, 0.14)',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};

export default config;

