import React from 'react';
import Svg, { Path, Circle, Rect } from 'react-native-svg';

// Íconos de tipo de evento — SVG line-art, mismo grosor de trazo (1.3–1.5).
// Cada ícono recibe (color, size). Sin emojis (consistencia con el resto del UI).
export const EventIcon = {
  birthday: (c, s = 26) => (
    <Svg width={s} height={s} viewBox="0 0 32 32" fill="none">
      <Path d="M16 4v3M12 4v3M20 4v3" stroke={c} strokeWidth={1.5} strokeLinecap="round" />
      <Path d="M5 14h22v10a2 2 0 01-2 2H7a2 2 0 01-2-2V14z" stroke={c} strokeWidth={1.5} strokeLinejoin="round" />
      <Path d="M5 19c2 1 4 1 5.5 0s3.5-1 5.5 0 4 1 5.5 0 3.5-1 5.5 0" stroke={c} strokeWidth={1.5} strokeLinecap="round" />
      <Path d="M9 14V9M16 14V8M23 14V9" stroke={c} strokeWidth={1.5} strokeLinecap="round" />
    </Svg>
  ),
  ring: (c, s = 26) => (
    <Svg width={s} height={s} viewBox="0 0 32 32" fill="none">
      <Path d="M11 9l5-5 5 5-5 6-5-6z" stroke={c} strokeWidth={1.5} strokeLinejoin="round" />
      <Circle cx={16} cy={22} r={7} stroke={c} strokeWidth={1.5} />
    </Svg>
  ),
  building: (c, s = 26) => (
    <Svg width={s} height={s} viewBox="0 0 32 32" fill="none">
      <Path d="M6 28V8l10-4 10 4v20" stroke={c} strokeWidth={1.5} strokeLinejoin="round" />
      <Path d="M6 28h20" stroke={c} strokeWidth={1.5} strokeLinecap="round" />
      <Rect x={11} y={12} width={3} height={3} stroke={c} strokeWidth={1.3} />
      <Rect x={18} y={12} width={3} height={3} stroke={c} strokeWidth={1.3} />
      <Rect x={11} y={19} width={3} height={3} stroke={c} strokeWidth={1.3} />
      <Rect x={18} y={19} width={3} height={3} stroke={c} strokeWidth={1.3} />
    </Svg>
  ),
  plane: (c, s = 26) => (
    <Svg width={s} height={s} viewBox="0 0 32 32" fill="none">
      <Path d="M3 17l26-10-6 21-7-9-13-2z" stroke={c} strokeWidth={1.5} strokeLinejoin="round" />
      <Path d="M16 19l5-5" stroke={c} strokeWidth={1.5} strokeLinecap="round" />
    </Svg>
  ),
  tent: (c, s = 26) => (
    <Svg width={s} height={s} viewBox="0 0 32 32" fill="none">
      <Path d="M3 26L16 5l13 21" stroke={c} strokeWidth={1.5} strokeLinejoin="round" />
      <Path d="M16 5v21M10 26l6-9 6 9" stroke={c} strokeWidth={1.5} strokeLinejoin="round" />
    </Svg>
  ),
  pencil: (c, s = 26) => (
    <Svg width={s} height={s} viewBox="0 0 32 32" fill="none">
      <Path d="M21 4l7 7-17 17H4v-7L21 4z" stroke={c} strokeWidth={1.5} strokeLinejoin="round" />
      <Path d="M18 7l7 7" stroke={c} strokeWidth={1.5} />
    </Svg>
  ),
  house: (c, s = 26) => (
    <Svg width={s} height={s} viewBox="0 0 32 32" fill="none">
      <Path d="M4 15L16 5l12 10" stroke={c} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M7 13v14h18V13" stroke={c} strokeWidth={1.5} strokeLinejoin="round" />
      <Path d="M13 27v-8h6v8" stroke={c} strokeWidth={1.5} strokeLinejoin="round" />
    </Svg>
  ),
  clock: (c, s = 26) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={9} stroke={c} strokeWidth={1.6} />
      <Path d="M12 7v5l3.5 2" stroke={c} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
};

// IDs alineados con los del NewAlbumScreen actual (cumple/boda/empresa/viaje/
// festival/custom) para que el cableado posterior sea directo. `emoji` se
// conserva porque la app lo guarda por álbum y lo usa en tarjetas/notificaciones.
export const EVENTS = [
  { id: 'cumple',   label: 'Cumpleaños',    icon: EventIcon.birthday, emoji: '🎂' },
  { id: 'boda',     label: 'Boda',          icon: EventIcon.ring,     emoji: '💍' },
  { id: 'viaje',    label: 'Viaje',         icon: EventIcon.plane,    emoji: '✈️' },
  { id: 'casa',     label: 'Casa',          icon: EventIcon.house,    emoji: '🏠' },
  { id: 'empresa',  label: 'Empresa',       icon: EventIcon.building, emoji: '🏢' },
  { id: 'festival', label: 'Festival',      icon: EventIcon.tent,     emoji: '🎪' },
  { id: 'custom',   label: 'Personalizado', icon: EventIcon.pencil,   emoji: '✏️' },
];
