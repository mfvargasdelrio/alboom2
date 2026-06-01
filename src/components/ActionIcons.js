import React from 'react';
import Svg, { Path } from 'react-native-svg';

const STROKE = 1.8;
const SIZE = 24;

// Íconos del row de acciones del detalle de foto.
// El color lo decide PhotoActionsRow (brand/muted/error) — theme-aware.

export function HeartIcon({ active, color }) {
  return (
    <Svg viewBox="0 0 24 24" width={SIZE} height={SIZE} fill="none">
      <Path
        d="M12 21s-7-4.5-9.5-9C1 9 2 5 5.5 4 8 3.3 10.5 4.5 12 7c1.5-2.5 4-3.7 6.5-3 3.5 1 4.5 5 3 8-2.5 4.5-9.5 9-9.5 9z"
        fill={active ? color : 'none'}
        stroke={active ? 'none' : color}
        strokeWidth={STROKE}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function CommentIcon({ color }) {
  return (
    <Svg viewBox="0 0 24 24" width={SIZE} height={SIZE} fill="none">
      <Path
        d="M21 12a8 8 0 11-3.5-6.6L21 4l-1.4 3.6A8 8 0 0121 12z"
        stroke={color}
        strokeWidth={STROKE}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function SaveIcon({ active, color }) {
  return (
    <Svg viewBox="0 0 24 24" width={SIZE} height={SIZE} fill="none">
      <Path
        d="M6 4a1 1 0 011-1h10a1 1 0 011 1v17l-6-3.5-6 3.5V4z"
        fill={active ? color : 'none'}
        stroke={active ? 'none' : color}
        strokeWidth={STROKE}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function ShareIcon({ color }) {
  return (
    <Svg viewBox="0 0 24 24" width={SIZE} height={SIZE} fill="none">
      <Path
        d="M12 3v13M7 8l5-5 5 5"
        stroke={color}
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M4 14v6a1 1 0 001 1h14a1 1 0 001-1v-6"
        stroke={color}
        strokeWidth={STROKE}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function StarIcon({ active, color }) {
  return (
    <Svg viewBox="0 0 24 24" width={SIZE} height={SIZE} fill="none">
      <Path
        d="M12 3l2.7 5.4 6 .9-4.4 4.3 1 6L12 17l-5.3 2.6 1-6L3.3 9.3l6-.9L12 3z"
        fill={active ? color : 'none'}
        stroke={active ? 'none' : color}
        strokeWidth={STROKE}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function TrashIcon({ color }) {
  return (
    <Svg viewBox="0 0 24 24" width={SIZE} height={SIZE} fill="none">
      <Path
        d="M5 7h14M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2M7 7l1 14a1 1 0 001 1h6a1 1 0 001-1l1-14"
        stroke={color}
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
