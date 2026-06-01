import React from 'react';
import { View, Text, StyleSheet, Animated } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Props: visible (bool), message (string), dotColor (string), onHide (fn)
export function StatusToast({ visible, message, dotColor = '#7EB88E', onHide }) {
  const insets = useSafeAreaInsets();
  const translateY = React.useRef(new Animated.Value(-80)).current;

  React.useEffect(() => {
    if (visible) {
      Animated.spring(translateY, {
        toValue: 0,
        damping: 18,
        stiffness: 200,
        useNativeDriver: true,
      }).start();
      const timer = setTimeout(() => {
        Animated.timing(translateY, {
          toValue: -80,
          duration: 240,
          useNativeDriver: true,
        }).start(() => onHide?.());
      }, 3000);
      return () => clearTimeout(timer);
    } else {
      Animated.timing(translateY, {
        toValue: -80,
        duration: 240,
        useNativeDriver: true,
      }).start();
    }
  }, [visible]);

  return (
    <Animated.View
      style={[styles.container, { top: insets.top + 12, transform: [{ translateY }] }]}
      pointerEvents="none"
    >
      <View style={styles.pill}>
        <View style={[styles.dot, { backgroundColor: dotColor }]} />
        <Text style={styles.label}>{message}</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 100,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#1A1614',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 9999,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  label: {
    fontSize: 11,
    fontFamily: 'Geist_700Bold',
    color: 'white',
    letterSpacing: 1,
  },
});
