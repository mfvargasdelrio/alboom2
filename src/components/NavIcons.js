import React from 'react';
import Svg, { Path, Circle } from 'react-native-svg';

const STROKE = 1.8;
const STROKE_ACTIVE_SEARCH = 2.2;
const SIZE = 26;

// Familia de íconos del nav inferior. Props: active (bool), color (string).
// El color lo decide el tab bar (brand si activo, muted si inactivo) — theme-aware.

export function HomeIcon({ active, color }) {
  return (
    <Svg viewBox="0 0 24 24" width={SIZE} height={SIZE} fill="none">
      {active ? (
        <Path
          d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-7h-6v7H4a1 1 0 01-1-1V10.5z"
          fill={color}
        />
      ) : (
        <Path
          d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-7h-6v7H4a1 1 0 01-1-1V10.5z"
          stroke={color}
          strokeWidth={STROKE}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
    </Svg>
  );
}

export function SearchIcon({ active, color }) {
  const sw = active ? STROKE_ACTIVE_SEARCH : STROKE;
  return (
    <Svg viewBox="0 0 24 24" width={SIZE} height={SIZE} fill="none">
      <Circle cx={11} cy={11} r={7} stroke={color} strokeWidth={sw} />
      <Path d="M16.5 16.5l4 4" stroke={color} strokeWidth={sw} strokeLinecap="round" />
      {active && <Circle cx={11} cy={11} r={2.5} fill={color} />}
    </Svg>
  );
}

export function BellIcon({ active, color }) {
  return (
    <Svg viewBox="0 0 24 24" width={SIZE} height={SIZE} fill="none">
      {active ? (
        <>
          <Path d="M6 9.5a6 6 0 0112 0V13l1.5 3h-15L6 13V9.5z" fill={color} />
          <Path
            d="M10 19a2 2 0 004 0"
            stroke={color}
            strokeWidth={STROKE}
            strokeLinecap="round"
            fill="none"
          />
        </>
      ) : (
        <>
          <Path
            d="M6 9.5a6 6 0 0112 0V13l1.5 3h-15L6 13V9.5z"
            stroke={color}
            strokeWidth={STROKE}
            strokeLinejoin="round"
          />
          <Path
            d="M10 19a2 2 0 004 0"
            stroke={color}
            strokeWidth={STROKE}
            strokeLinecap="round"
          />
        </>
      )}
    </Svg>
  );
}

export function ProfileIcon({ active, color }) {
  return (
    <Svg viewBox="0 0 24 24" width={SIZE} height={SIZE} fill="none">
      {active ? (
        <>
          <Circle cx={12} cy={8} r={4} fill={color} />
          <Path
            d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7v.5a.5.5 0 01-.5.5h-15a.5.5 0 01-.5-.5V21z"
            fill={color}
          />
        </>
      ) : (
        <>
          <Circle cx={12} cy={8} r={4} stroke={color} strokeWidth={STROKE} />
          <Path
            d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"
            stroke={color}
            strokeWidth={STROKE}
            strokeLinecap="round"
          />
        </>
      )}
    </Svg>
  );
}

export function UploadIcon() {
  // Acción central — siempre blanca sobre el círculo brand.
  return (
    <Svg viewBox="0 0 24 24" width={22} height={22} fill="none">
      <Path
        d="M12 20V5M5 12l7-7 7 7"
        stroke="#fff"
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
