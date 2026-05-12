import React from 'react';

export const COLORS_LIGHT = {
  // Colores base
  bg:         '#F7F5F2',
  surface:    '#FFFFFF',
  surface2:   '#F0EDE8',
  brand:      '#C94B75',
  brandLight: '#FBEAF0',
  brandDark:  '#A33A5E',
  text:       '#1C1917',
  textSoft:   '#78716C',
  textFaint:  '#A8A29E',
  border:     '#E8E3DC',
  success:      '#16A34A',
  successBg:    '#DCFCE7',
  successDark:  '#3B6D11',
  successLight: '#EAF3DE',
  warn:         '#92400E',
  warnBg:       '#FEF3C7',
  error:        '#E53935',
  errorBg:      '#FFEBEE',
  neutral:      '#F3F4F6',
  neutralBorder:'#D1D5DB',
  // Sombra universal
  shadow: {
    shadowColor: '#1C1917',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 3,
  },
  shadowSm: {
    shadowColor: '#1C1917',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
};

export const COLORS_DARK = {
  bg:         '#121212',
  surface:    '#1E1E1E',
  surface2:   '#2A2A2A',
  brand:      '#E8678A',
  brandLight: '#3D1F2A',
  brandDark:  '#C94B75',
  text:       '#F5F5F0',
  textSoft:   '#A8A29E',
  textFaint:  '#6B6560',
  border:     '#333333',
  success:      '#4ADE80',
  successBg:    '#14532D',
  successDark:  '#4ADE80',
  successLight: '#1A3A20',
  warn:         '#FCD34D',
  warnBg:       '#451A03',
  error:        '#EF5350',
  errorBg:      '#4A1515',
  neutral:      '#374151',
  neutralBorder:'#4B5563',
  shadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 5,
  },
  shadowSm: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.18,
    shadowRadius: 4,
    elevation: 3,
  },
};

// Fuentes DM Sans: se usan via fontFamily en los estilos
export const F = {
  regular:   'DMSans_400Regular',
  medium:    'DMSans_500Medium',
  semibold:  'DMSans_600SemiBold',
  bold:      'DMSans_700Bold',
};

// ============================================================
// DESIGN TOKENS
// ============================================================

// Spacing — escala 4px. Uso: padding/margin/gap.
// Regla mental: secciones=xl, cards=lg, elementos relacionados=sm
export const SP = {
  xs:   4,
  sm:   8,
  md:   12,
  lg:   16,
  xl:   24,
  '2xl': 32,
  '3xl': 48,
  '4xl': 64,
};

// Radius — bordes redondeados consistentes
export const R = {
  sm:   8,    // inputs, chips
  md:   12,   // botones, pills
  lg:   16,   // cards de álbum
  xl:   24,   // bottom sheets, modales
  full: 999,  // avatares, badges circulares
};

// Type scale — 7 tamaños con line-height precalculado
// Uso: <Text style={[T.h1, {color: C.text}]}>
export const T = {
  display: { fontSize: 32, lineHeight: 38, fontFamily: F.bold },
  h1:      { fontSize: 24, lineHeight: 30, fontFamily: F.bold },
  h2:      { fontSize: 20, lineHeight: 26, fontFamily: F.semibold },
  h3:      { fontSize: 17, lineHeight: 22, fontFamily: F.semibold },
  body:    { fontSize: 15, lineHeight: 22, fontFamily: F.regular },
  bodyMed: { fontSize: 15, lineHeight: 22, fontFamily: F.medium },
  caption: { fontSize: 13, lineHeight: 18, fontFamily: F.regular },
  micro:   { fontSize: 11, lineHeight: 14, fontFamily: F.medium },
};

// Touch targets mínimos (Apple HIG 44 / Material 48)
export const HIT = {
  min:     44,
  comfort: 48,
};

// Tamaños recurrentes de UI
export const SIZE = {
  iconSm:    16,
  iconMd:    20,
  iconLg:    24,
  iconXl:    32,
  avatarSm:  28,
  avatarMd:  40,
  avatarLg:  56,
  avatarXl:  80,
  inputH:    48,   // altura estándar de input/botón
  inputHsm:  40,   // input compacto
  fab:       56,   // floating action button
  tabBar:    56,
};

// Bordes
export const BORDER = {
  hair: StyleSheet_hairlineLike(), // ~0.5 en iOS, 1 en Android
  thin: 1,
  med:  2,
};
function StyleSheet_hairlineLike() {
  // Evita import circular: replicamos el valor de StyleSheet.hairlineWidth
  return 0.5;
}

// Z-index semántico — evita números mágicos
export const Z = {
  base:    0,
  raised:  1,
  sticky:  10,
  header:  20,
  fab:     30,
  sheet:   40,
  modal:   50,
  toast:   60,
};

// Duración de animaciones (ms)
export const DUR = {
  fast:   150,
  base:   220,
  slow:   320,
  page:   400,
};

export const ThemeContext = React.createContext({
  dark: false,
  toggle: () => {},
  colors: COLORS_LIGHT,
});

export function useTheme() { return React.useContext(ThemeContext); }

// Devuelve la paleta activa (claro u oscuro) para estilos inline
export function useC() { return React.useContext(ThemeContext).colors; }
