import React from 'react';
import { View, Text, Pressable, Animated, StyleSheet, Image } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useC, F } from '../../theme';
import { HomeIcon, SearchIcon, BellIcon, ProfileIcon, UploadIcon } from '../NavIcons';

const ICON_COMPONENTS = {
  Inicio: HomeIcon,
  Buscar: SearchIcon,
  Avisos: BellIcon,
  Perfil: ProfileIcon,
};

// Tab bar inferior: íconos SVG custom, dot pink indicador, micro-scale y crossfade del label.
// Props de React Navigation: state, navigation. Extra: unreadCount y onAdd, el botón del
// centro: no cambia de pestaña, recibe la que está a la vista.
export function AnimatedTabBar({ state, navigation, unreadCount = 0, onAdd }) {
  const C = useC();
  const insets = useSafeAreaInsets();

  const scales = React.useRef(state.routes.map(() => new Animated.Value(1))).current;
  const dotScales = React.useRef(
    state.routes.map((_, i) => new Animated.Value(i === state.index ? 1 : 0))
  ).current;
  const labelAnims = React.useRef(
    state.routes.map((_, i) => new Animated.Value(i === state.index ? 1 : 0))
  ).current;
  const didInit = React.useRef(false);
  const badgeScale = React.useRef(new Animated.Value(unreadCount > 0 ? 1 : 0)).current;
  const prevUnread = React.useRef(unreadCount);

  React.useEffect(() => {
    if (unreadCount > 0 && prevUnread.current === 0) {
      badgeScale.setValue(0);
      Animated.spring(badgeScale, { toValue: 1, damping: 12, stiffness: 200, useNativeDriver: true }).start();
    } else if (unreadCount === 0) {
      badgeScale.setValue(0);
    }
    prevUnread.current = unreadCount;
  }, [unreadCount]);

  React.useEffect(() => {
    const isFirst = !didInit.current;
    didInit.current = true;

    if (isFirst) {
      dotScales.forEach((d, i) => d.setValue(i === state.index ? 1 : 0));
      labelAnims.forEach((a, i) => a.setValue(i === state.index ? 1 : 0));
      return;
    }
    // dot: entra con spring en la tab activa, sale con timing en las demás
    dotScales.forEach((d, i) => {
      if (i === state.index) {
        d.setValue(0);
        Animated.spring(d, { toValue: 1, damping: 12, stiffness: 220, useNativeDriver: true }).start();
      } else {
        Animated.timing(d, { toValue: 0, duration: 120, useNativeDriver: true }).start();
      }
    });
    // micro-scale del ícono activo
    Animated.sequence([
      Animated.timing(scales[state.index], { toValue: 1.15, duration: 120, useNativeDriver: true }),
      Animated.timing(scales[state.index], { toValue: 1, duration: 120, useNativeDriver: true }),
    ]).start();
    // crossfade del label
    labelAnims.forEach((a, i) => {
      Animated.timing(a, {
        toValue: i === state.index ? 1 : 0,
        duration: 120,
        useNativeDriver: false,
      }).start();
    });
  }, [state.index]);

  return (
    <View
      style={[styles.bar, {
        backgroundColor: C.surface,
        borderTopColor: C.border,
        height: 56 + insets.bottom,
        paddingBottom: insets.bottom || 8,
      }]}
    >
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const isUpload = route.name === 'Subir';
        const onPress = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
        };

        if (isUpload) {
          return (
            <Pressable key={route.key} style={styles.tab} onPress={() => onAdd(state.routes[state.index])} accessibilityRole="button" accessibilityLabel="Agregar fotos">
              <View style={[styles.uploadBtn, { backgroundColor: C.brand }]}>
                <Image
                  source={require('../../../assets/ic_launcher_foreground.png')}
                  style={{ width: 46, height: 46 }}
                  resizeMode="contain"
                />
              </View>
            </Pressable>
          );
        }

        const Icon = ICON_COMPONENTS[route.name];
        const labelColor = labelAnims[index].interpolate({
          inputRange: [0, 1],
          outputRange: [C.textFaint, C.brand],
        });
        return (
          <Pressable key={route.key} style={styles.tab} onPress={onPress}>
            <View style={styles.iconWrap}>
              <Animated.View
                style={[styles.dot, {
                  backgroundColor: C.brand,
                  transform: [{ scale: dotScales[index] }],
                  opacity: dotScales[index],
                }]}
              />
              <Animated.View style={{ transform: [{ scale: scales[index] }] }}>
                {Icon && <Icon active={focused} color={focused ? C.brand : C.textFaint} />}
              </Animated.View>
              {route.name === 'Avisos' && unreadCount > 0 && (
                <Animated.View style={[styles.badge, {
                  backgroundColor: C.brand,
                  borderColor: C.surface,
                  transform: [{ scale: badgeScale }],
                }]}>
                  <Text style={styles.badgeText}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
                </Animated.View>
              )}
            </View>
            <Animated.Text style={[styles.label, { color: labelColor }]}>
              {route.name}
            </Animated.Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingTop: 8,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: -1 },
    elevation: 8,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    position: 'absolute',
    top: -9,
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  uploadBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -20,
    shadowColor: '#D4537E',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  label: {
    fontSize: 10.5,
    fontFamily: F.semibold,
    marginTop: 5,
  },
  badge: {
    position: 'absolute',
    top: -3,
    right: -8,
    borderRadius: 8,
    minWidth: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5,
  },
  badgeText: {
    color: '#fff',
    fontSize: 9,
    fontFamily: F.bold,
  },
});
