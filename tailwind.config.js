/** @type {import('tailwindcss').Config} */
const c = (v) => `rgb(var(--${v}) / <alpha-value>)`;

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: c('bg'),
        card: c('card'),
        emerald: { DEFAULT: c('emerald'), dark: c('emerald-dark') },
        mint: c('mint'),
        'mint-light': c('mint-light'),
        ink: c('ink'),
        muted: c('muted'),
        line: c('line'),
        danger: c('danger'),
        warn: c('warn'),
        info: c('info'),
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['"Fraunces Variable"', 'ui-serif', 'Georgia', 'serif'],
      },
      borderRadius: { lg: '12px', xl: '16px', '2xl': '20px' },
      boxShadow: {
        card: '0 1px 2px rgb(23 37 30 / 0.04), 0 4px 16px -8px rgb(23 37 30 / 0.08)',
        lift: '0 2px 4px rgb(23 37 30 / 0.05), 0 12px 32px -12px rgb(7 135 91 / 0.18)',
      },
      keyframes: {
        'fade-in': { from: { opacity: 0, transform: 'translateY(4px)' }, to: { opacity: 1, transform: 'none' } },
      },
      animation: { 'fade-in': 'fade-in .25s ease-out' },
    },
  },
  plugins: [],
};
