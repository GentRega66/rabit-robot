/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        cream: {
          50:  '#FFF8F3',
          100: '#FDEEE6',
          200: '#FAD9C9',
        },
        sakura: {
          300: '#FFC9D9',
          400: '#FFA9C0',
          500: '#FF8AAD',
        },
        sky2: {
          300: '#C6DFFF',
          400: '#9CC6FF',
          500: '#77AEFF',
          600: '#5F95F0',
        },
        ink: {
          800: '#4A4558',
          900: '#2E2A3A',
        },
      },
      fontFamily: {
        cute: ['"Comic Sans MS"', '"Hiragino Maru Gothic ProN"', 'ui-rounded', 'rounded'],
      },
      boxShadow: {
        soft: '0 6px 20px -8px rgba(255,138,173,.35), 0 2px 6px -2px rgba(119,174,255,.25)',
      },
      borderRadius: {
        pill: '999px',
      },
      backgroundImage: {
        'cream-grid':
          'radial-gradient(circle at 20% 10%, #FFE4EC 0%, transparent 40%), radial-gradient(circle at 80% 30%, #DCEBFF 0%, transparent 45%), radial-gradient(circle at 50% 90%, #FFE9F5 0%, transparent 50%)',
      },
    },
  },
  plugins: [],
};
