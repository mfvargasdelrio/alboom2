// src/theme.js
// Sistema de diseño alboom v1
// Pegá este archivo tal cual en tu repo.
// Importás los tokens donde haga falta:
//   import { colors, type, radius, spacing, shadow } from './theme';

export const colors = {
  brand:     '#D4537E',
  brandSoft: '#FBE7EE',
  ink:       '#1A1614',
  sub:       '#5A514C',
  muted:     '#8A807A',
  cream:     '#F7F5F2',  // bg principal de la app
  soft:      '#F0EEEA',  // bg secundario / cards en cream
  line:      'rgba(26,22,20,0.08)',
  sage:      '#7EB88E',  // éxito / "en zona"
  warn:      '#D97757',
  danger:    '#C9404B',
  white:     '#FFFFFF',
};

export const fonts = {
  display:       'Newsreader',          // títulos, números hero, wordmark
  displayItalic: 'Newsreader-Italic',
  ui:            'Geist',                // UI por defecto
  uiMedium:      'Geist-Medium',
  uiBold:        'Geist-Bold',
  mono:          'JetBrainsMono',        // código, debug, timestamps técnicos
};

export const type = {
  // Display — Newsreader serif
  heroXL:  { fontFamily: fonts.display, fontSize: 56, letterSpacing: -1.5, lineHeight: 56 },
  heroL:   { fontFamily: fonts.display, fontSize: 36, letterSpacing: -1,   lineHeight: 38 },
  title:   { fontFamily: fonts.display, fontSize: 24, letterSpacing: -0.5, lineHeight: 28 },
  titleSm: { fontFamily: fonts.display, fontSize: 20, letterSpacing: -0.4, lineHeight: 24 },

  // UI — Geist sans
  bodyL:   { fontFamily: fonts.ui,       fontSize: 16, lineHeight: 22 },
  body:    { fontFamily: fonts.ui,       fontSize: 14, lineHeight: 20 },
  bodyBold:{ fontFamily: fonts.uiBold,   fontSize: 14, lineHeight: 20 },
  caption: { fontFamily: fonts.ui,       fontSize: 12, lineHeight: 16 },
  micro:   { fontFamily: fonts.uiBold,   fontSize: 10, lineHeight: 12,
             letterSpacing: 0.8, textTransform: 'uppercase' },
};

export const radius = {
  xs: 4,    // inputs pequeños
  sm: 10,   // tiles
  md: 14,   // botones, list items
  lg: 18,   // cards
  xl: 22,   // sheets, modales
  pill: 9999,
};

export const spacing = {
  0:  0,
  1:  4,
  2:  8,
  3:  12,
  4:  16,
  5:  20,
  6:  24,
  8:  32,
  10: 40,
  12: 48,
  16: 64,
};

export const shadow = {
  sm: {
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  md: {
    shadowColor: '#000',
    shadowOpacity: 0.10,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  lg: {
    shadowColor: '#3A202A',
    shadowOpacity: 0.30,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
  brand: {
    shadowColor: colors.brand,
    shadowOpacity: 0.40,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
};

export const motion = {
  duration: { fast: 120, base: 240, slow: 420, hero: 700 },
  easing:   {
    standard: [0.20, 0.00, 0.00, 1.00],  // entrada estándar
    emphasis: [0.30, 0.00, 0.10, 1.00],  // entrada con personalidad
    out:      [0.00, 0.00, 0.20, 1.00],  // salida
  },
};

export default { colors, fonts, type, radius, spacing, shadow, motion };
