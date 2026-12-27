import React from 'react';
import { View, Text, Animated, StyleSheet } from 'react-native';

const CREAM = '#F7F5F2';
const SAGE = '#7EB88E';

// Overlay transitorio de éxito al crear un álbum.
// Props: visible (bool), albumName (string), onDone (fn)
export function WizardSuccessScreen({ visible, albumName, onDone }) {
  const overlay = React.useRef(new Animated.Value(0)).current;
  const titleY = React.useRef(new Animated.Value(30)).current;
  const titleOpacity = React.useRef(new Animated.Value(0)).current;
  const circleScale = React.useRef(new Animated.Value(0)).current;
  const checkW = React.useRef(new Animated.Value(0)).current;
  const checkH = React.useRef(new Animated.Value(0)).current;

  React.useEffect(() => {
    if (!visible) return;
    overlay.setValue(0);
    titleY.setValue(30);
    titleOpacity.setValue(0);
    circleScale.setValue(0);
    checkW.setValue(0);
    checkH.setValue(0);

    Animated.timing(overlay, { toValue: 1, duration: 240, useNativeDriver: true }).start();
    Animated.parallel([
      Animated.spring(titleY, { toValue: 0, damping: 14, stiffness: 200, useNativeDriver: true }),
      Animated.timing(titleOpacity, { toValue: 1, duration: 300, useNativeDriver: true }),
    ]).start();
    Animated.spring(circleScale, {
      toValue: 1, damping: 12, stiffness: 180, delay: 100, useNativeDriver: true,
    }).start();
    Animated.sequence([
      Animated.delay(380),
      Animated.timing(checkW, { toValue: 22, duration: 160, useNativeDriver: false }),
      Animated.timing(checkH, { toValue: 38, duration: 320, useNativeDriver: false }),
    ]).start();

    const t = setTimeout(() => {
      Animated.timing(overlay, { toValue: 0, duration: 300, useNativeDriver: true })
        .start(() => onDone?.());
    }, 1600);
    return () => clearTimeout(t);
  }, [visible]);

  if (!visible) return null;

  return (
    <Animated.View style={[styles.overlay, { opacity: overlay }]}>
      <Animated.Text
        style={[styles.title, {
          opacity: titleOpacity,
          transform: [{ translateY: titleY }],
        }]}
      >
        {albumName || 'Tu álbum'}
      </Animated.Text>

      <Animated.View style={[styles.circle, { transform: [{ scale: circleScale }] }]}>
        <View style={styles.checkStage}>
          <Animated.View
            style={{
              position: 'absolute',
              right: 14,
              bottom: 16,
              width: checkW,
              height: checkH,
              borderRightWidth: 7,
              borderBottomWidth: 7,
              borderColor: 'white',
              transform: [{ rotate: '45deg' }],
              transformOrigin: 'right bottom',
            }}
          />
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: CREAM,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 200,
  },
  title: {
    fontSize: 34,
    fontFamily: 'Newsreader_700Bold',
    color: '#1A1614',
    textAlign: 'center',
    paddingHorizontal: 40,
    marginBottom: 32,
  },
  circle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: SAGE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkStage: {
    width: 56,
    height: 56,
  },
});
