import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors, F } from '../../theme';

const STEPS = [
  { n: 1, l: 'Básico' },
  { n: 2, l: 'Detalles' },
  { n: 3, l: 'Zona' },
];

// Stepper editorial: línea que se llena de rosa al avanzar, números en
// Newsreader, check al completar, halo suave en el activo.
export default function Stepper({ current = 1 }) {
  return (
    <View style={styles.wrap}>
      {STEPS.map((s, i) => {
        const active = current === s.n;
        const done = current > s.n;
        const filled = active || done;
        return (
          <React.Fragment key={s.n}>
            <View style={styles.col}>
              <View style={[styles.bubble, filled && styles.bubbleOn, active && styles.bubbleHalo]}>
                {done ? (
                  <Svg width={14} height={14} viewBox="0 0 14 14">
                    <Path d="M3 7l3 3 5-6" stroke="#fff" strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
                  </Svg>
                ) : (
                  <Text style={[styles.num, filled && styles.numOn]}>{s.n}</Text>
                )}
              </View>
              <Text style={[styles.label, active && styles.labelOn]}>{s.l}</Text>
            </View>
            {i < STEPS.length - 1 && (
              <View style={[styles.line, done && styles.lineOn]} />
            )}
          </React.Fragment>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 22, paddingTop: 4, paddingBottom: 22 },
  col: { alignItems: 'center', width: 56 },
  bubble: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: 'rgba(26,22,20,0.06)',
    alignItems: 'center', justifyContent: 'center',
  },
  bubbleOn: { backgroundColor: colors.brand },
  // halo: borde suave alrededor del activo (4px brand a 13% opacidad)
  bubbleHalo: { borderWidth: 4, borderColor: 'rgba(212,83,126,0.13)' },
  // Newsreader real cargado vía useFonts (F.display); con custom fonts el peso
  // viene del nombre de familia, no de fontWeight.
  num: { fontFamily: F.display, fontSize: 17, color: colors.muted },
  numOn: { color: '#fff' },
  label: { fontFamily: F.regular, fontSize: 11, color: colors.muted, marginTop: 6 },
  labelOn: { color: colors.brand, fontFamily: F.semibold },
  // la línea conecta los bubbles; alineada al centro vertical del bubble
  line: { flex: 1, height: 2, backgroundColor: 'rgba(26,22,20,0.08)', marginTop: 16 },
  lineOn: { backgroundColor: colors.brand },
});
