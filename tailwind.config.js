'use strict';
module.exports = {
  content: ['./views/**/*.ejs', './public/js/*.js', './services/icons.js', './middleware/render.js'],
  safelist: ['left-available', 'left-low', 'left-sold_out', 'left-not_cooked'],
  theme: {
    screens: { sm: '560px', md: '768px', lg: '1024px', xl: '1280px' },
    colors: {
      transparent: 'transparent', current: 'currentColor', white: '#FFFFFF', paper: '#FFFFFF', ash: '#F4F4F2', line: '#DEDEDA', edge: '#85857F',
      red: { DEFAULT: '#ED1A23', deep: '#CF111A', dark: '#A50D14' }, char: '#1F1F1F', smoke: '#5C5C5C',
      green: { DEFAULT: '#00A34D', deep: '#007A3A' }, gold: '#E6E51A'
    },
    fontFamily: { sans: ['Archivo', 'system-ui', 'sans-serif'] },
    borderRadius: { none: '0', DEFAULT: '4px', lg: '10px', full: '999px' },
    extend: { maxWidth: { page: '1240px' }, minHeight: { touch: '44px' }, minWidth: { touch: '44px' } }
  }
};
