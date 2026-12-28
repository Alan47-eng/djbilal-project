const brandColors = {
  50: '#fff7f3',
  100: '#fde8df',
  200: '#f7cabb',
  300: '#e2a18e',
  400: '#d17d65',
  500: '#c8644b',
  600: '#a95640',
  700: '#884332',
  800: '#66362c',
  900: '#482b25',
  950: '#281915',
};

module.exports = {
  content: [
    "./index.html",
    "./src/**/*.{js,jsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: brandColors,
        violet: brandColors,
        purple: brandColors,
      },
    },
  },
  plugins: [],
}
