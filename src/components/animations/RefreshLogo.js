import React from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Indicador de pull-to-refresh: el wordmark "alboom" rotando.
// Props: refreshing (bool)
export function RefreshLogo({ refreshing }) {
  const insets = useSafeAreaInsets();
  const rotate = React.useRef(new Animated.Value(0)).current;
  const opacity = React.useRef(new Animated.Value(0)).current;
  const loopRef = React.useRef(null);

  React.useEffect(() => {
    if (refreshing) {
      rotate.setValue(0);
      loopRef.current = Animated.loop(
        Animated.timing(rotate, {
          toValue: 1,
          duration: 900,
          easing: Easing.linear,
          useNativeDriver: true,
        })
      );
      loopRef.current.start();
      Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    } else {
      Animated.timing(opacity, { toValue: 0, duration: 320, useNativeDriver: true }).start(
        () => loopRef.current?.stop()
      );
    }
    return () => loopRef.current?.stop();
  }, [refreshing]);

  const spin = rotate.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  return (
    <Animated.View style={[styles.wrap, { top: insets.top + 8, opacity }]} pointerEvents="none">
      <Animated.Text style={[styles.logo, { transform: [{ rotate: spin }] }]}>
        alboom
      </Animated.Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 50,
  },
  logo: {
    fontSize: 22,
    fontFamily: 'Newsreader_500Medium_Italic',
    color: '#D4537E',
  },
});
