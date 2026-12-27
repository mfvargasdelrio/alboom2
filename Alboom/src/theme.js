import React from 'react';

// ============================================================
// ALBOOM DESIGN SYSTEM v1
// Tokens originales de Claude Design (handoff/src/theme.js)
// + capa de compatibilidad para no romper app.js (8700+ líneas)
// ============================================================

// ─── PALETA PRIMARIA — handoff Claude Design ─────────────────
export const colors = {
  brand:     '#D4537E',                  // Pink — solo aparece cuando algo está activo/sucediendo
  brandSoft: '#FBE7EE',                  // Background sutil de brand
  ink:       '#1A1614',                  // Texto principal
  sub:       '#5A514C',                  // Texto secundario
  muted:     '#8A807A',                  // Texto terciario / placeholder
  cream:     '#F7F5F2',                  // Background principal
  soft:      '#F0EEEA',                  // Background secundario / cards en cream
  line:      'rgba(26,22,20,0.08)',      // Bordes sutiles
  sage:      '#7EB88E',                  // Éxito / "en zona"
  live:      '#5FAE7E',                  // Estado vivo (en zona / subiendo) — sage saturado
  liveTint:  '#E7F1EA',                  // Fondo de cards/chips "vivos"
  liveLine:  'rgba(79,158,114,0.35)',    // Borde de card viva
  warn:      '#D97757',                  // Advertencia
  danger:    '#C9404B',                  // Error / destructivo
  white:     '#FFFFFF',
};

// ─── FUENTES ──────────────────────────────────────────────────
// Nombres oficiales del handoff (display: 'Newsreader', etc.)
// — el mapeo a los nombres reales de @expo-google-fonts se hace
// abajo en `F` (capa compat) y al cargar en App() vía useFonts.
export const fonts = {
  display:       'Newsreader',          // Títulos, números hero, wordmark
  displayItalic: 'Newsreader-Italic',   // Cursiva para 1 palabra emocional por título
  ui:            'Geist',               // UI por defecto
  uiMedium:      'Geist-Medium',
  uiBold:        'Geist-Bold',
  mono:          'JetBrainsMono',       // Código, debug, timestamps técnicos
};

// ─── TIPOGRAFÍA — escala de tamaños ──────────────────────────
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

// ─── RADIUS ──────────────────────────────────────────────────
export const radius = {
  xs:   4,      // inputs pequeños
  sm:   10,     // tiles
  md:   14,     // botones, list items
  lg:   18,     // cards
  xl:   22,     // sheets, modales
  pill: 9999,
};

// ─── SPACING (múltiplos de 4) ────────────────────────────────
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

// ─── SOMBRAS ─────────────────────────────────────────────────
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

// ─── MOTION (animaciones) ────────────────────────────────────
export const motion = {
  duration: { fast: 120, base: 240, slow: 420, hero: 700 },
  easing:   {
    standard: [0.20, 0.00, 0.00, 1.00],  // entrada estándar
    emphasis: [0.30, 0.00, 0.10, 1.00],  // entrada con personalidad
    out:      [0.00, 0.00, 0.20, 1.00],  // salida
  },
};

// ============================================================
// ─── CAPA DE COMPATIBILIDAD ──────────────────────────────────
// ============================================================
// `app.js` (~8700 líneas) usa estos exports antiguos. Mantenemos
// los nombres pero apuntamos a los valores NUEVOS del handoff.
// Cuando se refactorice cada pantalla, se puede usar `colors`,
// `type`, `radius` etc. directamente y deprecar los antiguos.

export const COLORS_LIGHT = {
  // Base — mapeo a tokens nuevos
  bg:           colors.cream,            // antes: #F7F5F2 (igual)
  surface:      colors.white,
  surface2:     colors.soft,             // antes: #F0EDE8 → soft
  brand:        colors.brand,            // antes: #C94B75 → #D4537E
  brandLight:   colors.brandSoft,        // antes: #FBEAF0 → #FBE7EE
  brandDark:    '#A8425F',               // tono dark del brand
  text:         colors.ink,              // antes: #1C1917 → #1A1614
  textSoft:     colors.sub,              // antes: #78716C → #5A514C
  textFaint:    colors.muted,            // antes: #A8A29E → #8A807A
  border:       colors.line,             // antes: #E8E3DC → rgba con alpha
  success:      colors.sage,             // antes: #16A34A → #7EB88E
  successBg:    '#E8F1EA',
  successDark:  '#5E946F',
  successLight: '#EAF3EC',
  live:         colors.live,             // estado vivo (en zona / subiendo)
  liveTint:     colors.liveTint,
  liveLine:     colors.liveLine,
  warn:         colors.warn,             // antes: #92400E → #D97757
  warnBg:       '#FBE9DD',
  error:        colors.danger,           // antes: #E53935 → #C9404B
  errorBg:      '#FBE5E7',
  neutral:      '#F3F4F6',
  neutralBorder:'#D1D5DB',
  // Sombras (usar nuevos tokens shadow.X cuando sea posible)
  shadow:   shadow.md,
  shadowSm: shadow.sm,
};

export const COLORS_DARK = {
  bg:           '#121212',
  surface:      '#1E1E1E',
  surface2:     '#2A2A2A',
  brand:        '#E66B9A',               // brand v2 dark
  brandLight:   '#3D1F2A',
  brandDark:    colors.brand,
  text:         '#F5F5F0',
  textSoft:     '#A8A29E',
  textFaint:    '#6B6560',
  border:       'rgba(255,255,255,0.08)',
  success:      '#9CCC9F',
  successBg:    '#1F2515',
  successDark:  '#9CCC9F',
  successLight: '#1A3A20',
  live:         '#7EC79A',               // estado vivo (variante dark, más brillante)
  liveTint:     '#16321F',               // fondo vivo (dark)
  liveLine:     'rgba(126,199,154,0.30)',
  warn:         '#E89070',
  warnBg:       '#3A1F10',
  error:        '#E55A65',
  errorBg:      '#4A1515',
  neutral:      '#374151',
  neutralBorder:'#4B5563',
  shadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.30,
    shadowRadius: 24,
    elevation: 8,
  },
  shadowSm: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 6,
    elevation: 3,
  },
};

// Fuentes — los nombres reales que devuelve @expo-google-fonts
// (cuando se cargan via useFonts en App). Si la fuente no carga,
// React Native cae al system font automáticamente.
export const F = {
  // UI — Geist sans (antes: DM Sans)
  regular:       'Geist_400Regular',
  medium:        'Geist_500Medium',
  semibold:      'Geist_600SemiBold',
  bold:          'Geist_700Bold',
  // Display — Newsreader serif
  display:       'Newsreader_500Medium',
  displayBold:   'Newsreader_700Bold',
  displayItalic: 'Newsreader_500Medium_Italic',
  // Mono — JetBrains Mono
  mono:          'JetBrainsMono_400Regular',
};

// Type scale legacy — apunta al type scale nuevo donde corresponde
export const T = {
  hero:    type.heroL,
  display: type.title,
  h1:      { fontSize: 24, lineHeight: 30, fontFamily: F.bold },
  h2:      { fontSize: 20, lineHeight: 26, fontFamily: F.semibold },
  h3:      { fontSize: 17, lineHeight: 22, fontFamily: F.semibold },
  body:    { fontSize: 15, lineHeight: 22, fontFamily: F.regular },
  bodyMed: { fontSize: 15, lineHeight: 22, fontFamily: F.medium },
  caption: { fontSize: 13, lineHeight: 18, fontFamily: F.regular },
  micro:   { fontSize: 11, lineHeight: 14, fontFamily: F.medium },
  mono:    { fontSize: 12, lineHeight: 16, fontFamily: F.mono },
};

// Spacing legacy — mismo valor que `spacing` pero con nombres simbólicos
export const SP = {
  xs:    spacing[1],   // 4
  sm:    spacing[2],   // 8
  md:    spacing[3],   // 12
  lg:    spacing[4],   // 16
  xl:    spacing[6],   // 24
  '2xl': spacing[8],   // 32
  '3xl': spacing[12],  // 48
  '4xl': spacing[16],  // 64
};

// Radius legacy
export const R = {
  xs:    radius.xs,    // 4
  sm:    radius.sm,    // 10
  md:    radius.md,    // 14
  lg:    radius.lg,    // 18
  xl:    radius.xl,    // 22
  '2xl': 28,
  full:  radius.pill,  // 9999
};

// ─── TOKENS DE LAYOUT (legacy, sin equivalente en handoff) ───
export const HIT = { min: 44, comfort: 48 };

export const SIZE = {
  iconSm:    16,
  iconMd:    20,
  iconLg:    24,
  iconXl:    32,
  avatarSm:  28,
  avatarMd:  40,
  avatarLg:  56,
  avatarXl:  80,
  inputH:    48,
  inputHsm:  40,
  fab:       56,
  tabBar:    56,
};

export const BORDER = { hair: 0.5, thin: 1, med: 2 };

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

export const DUR = motion.duration;

// ─── THEMECONTEXT (sigue funcionando igual) ──────────────────
export const ThemeContext = React.createContext({
  dark: false,
  toggle: () => {},
  colors: COLORS_LIGHT,
});

export function useTheme() { return React.useContext(ThemeContext); }

// Devuelve la paleta activa (claro u oscuro) para estilos inline
export function useC() { return React.useContext(ThemeContext).colors; }

// ─── DEFAULT EXPORT (matches handoff) ────────────────────────
export default { colors, fonts, type, radius, spacing, shadow, motion };
