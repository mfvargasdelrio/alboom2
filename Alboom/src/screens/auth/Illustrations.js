import React from 'react';
import Svg, { Path, Circle, Ellipse, Rect, G } from 'react-native-svg';
import { colors } from '../../theme';

// Ícono oficial de Google (multicolor) — para el botón de login.
export function GoogleIcon({ size = 18 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <Path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <Path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
      <Path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </Svg>
  );
}

// ─── Ilustraciones del onboarding (line-art, sin emoji) ──────────────────────
// Base tintada + trazo ink/brand, mismo lenguaje en las 4.

export function OnbCamera({ size = 230 }) {
  return (
    <Svg width={size} height={size * 0.74} viewBox="0 0 240 178" fill="none">
      <Ellipse cx={120} cy={150} rx={94} ry={18} fill={colors.brandSoft} opacity={0.7} />
      <Rect x={60} y={64} width={120} height={76} rx={16} fill="#fff" stroke={colors.ink} strokeWidth={2.4} />
      <Path d="M92 64l9-15h38l9 15" fill="#fff" stroke={colors.ink} strokeWidth={2.4} strokeLinejoin="round" />
      <Circle cx={120} cy={104} r={23} stroke={colors.brand} strokeWidth={2.4} />
      <Circle cx={120} cy={104} r={10} fill={colors.brand} />
      <Circle cx={160} cy={82} r={3.5} fill={colors.ink} />
    </Svg>
  );
}

export function OnbZone({ size = 230 }) {
  return (
    <Svg width={size} height={size * 0.74} viewBox="0 0 280 220" fill="none">
      <Ellipse cx={140} cy={170} rx={110} ry={28} fill="#fbe7ee" opacity={0.65} />
      <Ellipse cx={140} cy={170} rx={78} ry={20} fill="#f7d4e0" opacity={0.8} />
      <Ellipse cx={140} cy={170} rx={110} ry={28} fill="none" stroke={colors.brand} strokeWidth={1.5} strokeDasharray="3 5" />
      <Path d="M140 40 C 165 40, 182 60, 182 84 C 182 112, 140 170, 140 170 C 140 170, 98 112, 98 84 C 98 60, 115 40, 140 40 Z" fill={colors.brand} stroke={colors.ink} strokeWidth={2.4} />
      <Ellipse cx={128} cy={68} rx={12} ry={7} fill="#fff" opacity={0.25} />
      <Circle cx={140} cy={82} r={14} fill="#fff" />
      <Circle cx={140} cy={82} r={6} fill={colors.ink} />
      <G stroke={colors.brand} strokeWidth={2.4} strokeLinecap="round">
        <Path d="M40 60l0 8M36 64l8 0" />
        <Path d="M240 90l0 8M236 94l8 0" />
        <Path d="M50 168l0 5M47 170.5l5 0" />
      </G>
    </Svg>
  );
}

export function OnbPeople({ size = 230 }) {
  return (
    <Svg width={size} height={size * 0.74} viewBox="0 0 240 178" fill="none">
      <Ellipse cx={120} cy={150} rx={94} ry={18} fill={colors.brandSoft} opacity={0.7} />
      <Circle cx={70} cy={86} r={15} fill="#fff" stroke={colors.ink} strokeWidth={2.2} />
      <Path d="M48 134c0-14 10-23 22-23" fill="none" stroke={colors.ink} strokeWidth={2.2} strokeLinecap="round" />
      <Circle cx={170} cy={86} r={15} fill="#fff" stroke={colors.ink} strokeWidth={2.2} />
      <Path d="M192 134c0-14-10-23-22-23" fill="none" stroke={colors.ink} strokeWidth={2.2} strokeLinecap="round" />
      <Circle cx={120} cy={70} r={21} fill={colors.brand} stroke={colors.ink} strokeWidth={2.4} />
      <Path d="M88 136c0-19 14-32 32-32s32 13 32 32" fill="#fff" stroke={colors.ink} strokeWidth={2.4} strokeLinejoin="round" />
    </Svg>
  );
}

export function OnbPlans({ size = 230 }) {
  return (
    <Svg width={size} height={size * 0.74} viewBox="0 0 240 178" fill="none">
      <Ellipse cx={120} cy={152} rx={94} ry={18} fill={colors.brandSoft} opacity={0.7} />
      <Rect x={78} y={58} width={84} height={72} rx={12} fill="#fff" stroke={colors.ink} strokeWidth={2.4} transform="rotate(-7 120 94)" />
      <Path d="M120 62l8 17 18 1-14 12 5 18-17-10-17 10 5-18-14-12 18-1z" fill={colors.brand} stroke={colors.ink} strokeWidth={2} strokeLinejoin="round" />
    </Svg>
  );
}
