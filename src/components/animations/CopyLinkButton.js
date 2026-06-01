import React from 'react';
import { View, Pressable, Animated, StyleSheet } from 'react-native';

const PINK = '#D4537E';
const SAGE = '#7EB88E';

// Botón "Copiar link" con transformación animada al pulsar.
// Props: onPress (fn — acción real de compartir), disabled (bool)
export function CopyLinkButton({ onPress, disabled }) {
  const [copied, setCopied] = React.useState(false);
  const bg = React.useRef(new Animated.Value(0)).current;       // 0 = pink, 1 = sage
  const textFade = React.useRef(new Animated.Value(0)).current; // 0 = "Copiar", 1 = "✓ Listo"
  const chip = React.useRef(new Animated.Value(0)).current;     // 0 = oculto, 1 = visible
  const timers = React.useRef([]);

  React.useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const handlePress = () => {
    if (disabled) return;
    onPress?.();
    if (copied) return;
    setCopied(true);
    Animated.timing(bg, { toValue: 1, duration: 240, useNativeDriver: false }).start();
    Animated.timing(textFade, { toValue: 1, duration: 120, useNativeDriver: true }).start();
    Animated.spring(chip, { toValue: 1, damping: 14, stiffness: 200, useNativeDriver: true }).start();
    timers.current.push(setTimeout(() => {
      Animated.timing(chip, { toValue: 0, duration: 200, useNativeDriver: true }).start();
    }, 1800));
    timers.current.push(setTimeout(() => {
      Animated.timing(bg, { toValue: 0, duration: 240, useNativeDriver: false }).start();
      Animated.timing(textFade, { toValue: 0, duration: 120, useNativeDriver: true }).start();
      setCopied(false);
    }, 2000));
  };

  const bgColor = bg.interpolate({ inputRange: [0, 1], outputRange: [PINK, SAGE] });
  const invFade = textFade.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });

  return (
    <View>
      <Animated.View
        style={[styles.chip, {
          opacity: chip,
          transform: [{ translateY: chip.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
        }]}
        pointerEvents="none"
      >
        <Animated.Text style={styles.chipText}>Link listo para compartir</Animated.Text>
      </Animated.View>

      <Pressable onPress={handlePress} disabled={disabled} style={{ opacity: disabled ? 0.5 : 1 }}>
        <Animated.View style={[styles.btn, { backgroundColor: bgColor }]}>
          <Animated.Text style={[styles.btnText, { opacity: invFade }]}>Copiar</Animated.Text>
          <Animated.View style={[StyleSheet.absoluteFill, styles.center]}>
            <Animated.Text style={[styles.btnText, { opacity: textFade }]}>✓ Listo</Animated.Text>
          </Animated.View>
        </Animated.View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  btn: {
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minWidth: 80,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: {
    fontSize: 13,
    fontFamily: 'Geist_600SemiBold',
    color: 'white',
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    position: 'absolute',
    bottom: 44,
    right: 0,
    backgroundColor: '#1A1614',
    borderRadius: 9999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  chipText: {
    fontSize: 11,
    fontFamily: 'Geist_600SemiBold',
    color: 'white',
  },
});
