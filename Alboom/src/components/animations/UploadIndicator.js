import React from 'react';
import { Text, StyleSheet, Animated } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Contador flotante de subida automática.
// Props: count (número de fotos en cola)
export function UploadIndicator({ count }) {
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = React.useState(count > 0);
  const opacity = React.useRef(new Animated.Value(0)).current;
  const scale = React.useRef(new Animated.Value(0.9)).current;
  const prevCount = React.useRef(count);

  // Aparece cuando hay fotos en cola
  React.useEffect(() => {
    if (count > 0 && !visible) setVisible(true);
  }, [count, visible]);

  // Entrada al hacerse visible
  React.useEffect(() => {
    if (!visible) return;
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 240, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, damping: 14, stiffness: 200, useNativeDriver: true }),
    ]).start();
  }, [visible]);

  // Micro-bounce al decrementar / salida al llegar a 0
  React.useEffect(() => {
    if (count > 0 && count < prevCount.current) {
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.15, duration: 120, useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1, duration: 120, useNativeDriver: true }),
      ]).start();
    }
    if (count === 0 && prevCount.current > 0) {
      Animated.parallel([
        Animated.timing(opacity, { toValue: 0, duration: 240, useNativeDriver: true }),
        Animated.timing(scale, { toValue: 0.9, duration: 240, useNativeDriver: true }),
      ]).start(() => setVisible(false));
    }
    prevCount.current = count;
  }, [count]);

  if (!visible) return null;

  return (
    <Animated.View
      style={[styles.circle, { bottom: insets.bottom + 70, opacity, transform: [{ scale }] }]}
      pointerEvents="none"
    >
      <Text style={styles.label}>↑ {count}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  circle: {
    position: 'absolute',
    right: 20,
    minWidth: 44,
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 22,
    backgroundColor: '#D4537E',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#D4537E',
    shadowOpacity: 0.4,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
    zIndex: 100,
  },
  label: {
    fontSize: 14,
    fontFamily: 'Geist_700Bold',
    color: 'white',
  },
});
