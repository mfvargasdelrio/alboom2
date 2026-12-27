import React from 'react';
import Svg, { Path, Rect } from 'react-native-svg';
import { qrPath } from '../utils/qr';

const MARGIN = 4; // borde blanco que necesitan los lectores

// Siempre negro sobre blanco, también en modo oscuro: si no, muchos lectores fallan.
export function QrCode({ value, size = 220 }) {
  const { size: modules, path } = React.useMemo(() => qrPath(value), [value]);
  const total = modules + MARGIN * 2;
  return (
    <Svg width={size} height={size} viewBox={`${-MARGIN} ${-MARGIN} ${total} ${total}`} accessibilityLabel="Código QR para unirse al álbum">
      <Rect x={-MARGIN} y={-MARGIN} width={total} height={total} fill="#FFFFFF" />
      <Path d={path} fill="#000000" />
    </Svg>
  );
}
