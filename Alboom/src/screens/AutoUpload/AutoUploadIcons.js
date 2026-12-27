import React from 'react';
import Svg, { Path, Circle } from 'react-native-svg';

// Set de íconos line-art para la pantalla de Subida automática (cero emojis).
// Reciben { color, size }.

export const PinIcon = ({ color, size = 22 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M12 2.5c-3.6 0-6.5 2.8-6.5 6.3 0 4.6 6.5 12.7 6.5 12.7s6.5-8.1 6.5-12.7c0-3.5-2.9-6.3-6.5-6.3z" stroke={color} strokeWidth={1.7} strokeLinejoin="round" />
    <Circle cx={12} cy={9} r={2.4} fill={color} />
  </Svg>
);

// pin con check adentro (estado "dentro de zona")
export const PinCheckIcon = ({ color, size = 17 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M12 2.5c-3.6 0-6.5 2.8-6.5 6.3 0 4.6 6.5 12.7 6.5 12.7s6.5-8.1 6.5-12.7c0-3.5-2.9-6.3-6.5-6.3z" stroke={color} strokeWidth={1.7} strokeLinejoin="round" />
    <Path d="M9.3 8.9l2 2 3.4-3.6" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

export const CameraIcon = ({ color, size = 20 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M3 8.5a2 2 0 012-2h1.5l1.2-1.8a1 1 0 01.83-.45h6.94a1 1 0 01.83.45L18.5 6.5H20a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2v-9z" stroke={color} strokeWidth={1.6} strokeLinejoin="round" />
    <Circle cx={12.5} cy={12.5} r={3.4} stroke={color} strokeWidth={1.6} />
  </Svg>
);

export const EditIcon = ({ color, size = 20 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M15.5 4.5l4 4L9 19l-4.5.5L5 15 15.5 4.5z" stroke={color} strokeWidth={1.7} strokeLinejoin="round" />
    <Path d="M13.5 6.5l4 4" stroke={color} strokeWidth={1.7} />
  </Svg>
);

export const RefreshIcon = ({ color, size = 18 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M4 5v5h5M20 19v-5h-5" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
    <Path d="M6.5 14a6 6 0 0010.5 2M17.5 10A6 6 0 007 8" stroke={color} strokeWidth={1.7} strokeLinecap="round" />
  </Svg>
);

export const SearchIcon = ({ color, size = 17 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx={11} cy={11} r={7} stroke={color} strokeWidth={2} />
    <Path d="M16.5 16.5l4 4" stroke={color} strokeWidth={2} strokeLinecap="round" />
  </Svg>
);

export const TrashIcon = ({ color, size = 15 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M5 7h14M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2M7 7l1 14a1 1 0 001 1h6a1 1 0 001-1l1-14" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

export const CheckIcon = ({ color, size = 13 }) => (
  <Svg width={size} height={size} viewBox="0 0 16 16" fill="none">
    <Path d="M3.5 8.5l3 3 6-7" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

export const UploadIcon = ({ color, size = 17 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M12 19V6M6 12l6-6 6 6" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);
