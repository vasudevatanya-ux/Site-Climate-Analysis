/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brownfield: {
          light: '#d97a4f',
          DEFAULT: '#b5502c',
          dark: '#7c3a20',
        },
      },
    },
  },
  plugins: [],
}
