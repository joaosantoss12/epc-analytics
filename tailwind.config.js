/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#0B0F1A',
        panel: '#121826',
        card: '#171E2E',
        line: 'rgba(255,255,255,0.07)',
        amber: { DEFAULT: '#F5B300', soft: 'rgba(245,179,0,0.12)', deep: '#C98F00' },
        win: { DEFAULT: '#2BD47D', soft: 'rgba(43,212,125,0.12)' },
        loss: { DEFAULT: '#FF5A5F', soft: 'rgba(255,90,95,0.12)' },
        pre: '#38A3FF',
        wait: { DEFAULT: '#7C8CFF', soft: 'rgba(124,140,255,0.12)' },
        fg: '#F2F4F8',
        sub: '#98A2B3',
        dim: '#5E6878',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      borderRadius: { xl: '12px', '2xl': '16px' },
    },
  },
  plugins: [],
};
