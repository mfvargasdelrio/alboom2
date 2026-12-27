import React from 'react';
import { View, Modal, TouchableOpacity, StyleSheet, Animated } from 'react-native';

export const REACTION_EMOJIS = ['❤️', '😂', '😍', '🔥', '🥹', '👏'];

// Selector flotante de reacciones con entrada escalonada y burst al elegir.
// Props: visible (bool), myReaction (string|null), onSelect(emoji) (fn), onClose (fn)
export function ReactionPicker({ visible, myReaction, onSelect, onClose }) {
  const scales = React.useRef(REACTION_EMOJIS.map(() => new Animated.Value(0))).current;
  const burst = React.useRef(new Animated.Value(1)).current;
  const [bursting, setBursting] = React.useState(null);

  React.useEffect(() => {
    if (visible) {
      setBursting(null);
      burst.setValue(1);
      Animated.stagger(
        30,
        scales.map(s =>
          Animated.spring(s, { toValue: 1, damping: 12, stiffness: 200, useNativeDriver: true })
        )
      ).start();
    } else {
      scales.forEach(s => s.setValue(0));
    }
  }, [visible]);

  const handlePick = (emoji, index) => {
    if (bursting !== null) return;
    setBursting(index);
    Animated.sequence([
      Animated.timing(burst, { toValue: 1.4, duration: 120, useNativeDriver: true }),
      Animated.timing(burst, { toValue: 0, duration: 180, useNativeDriver: true }),
    ]).start(() => onSelect(emoji));
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose}>
        <View style={styles.bar}>
          {REACTION_EMOJIS.map((emoji, i) => {
            const isBursting = bursting === i;
            return (
              <TouchableOpacity
                key={emoji}
                activeOpacity={0.7}
                onPress={() => handlePick(emoji, i)}
                style={styles.item}
              >
                <Animated.Text
                  style={{
                    fontSize: 34,
                    transform: [{ scale: isBursting ? burst : scales[i] }],
                  }}
                >
                  {emoji}
                </Animated.Text>
                {myReaction === emoji && !isBursting && <View style={styles.dot} />}
              </TouchableOpacity>
            );
          })}
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  bar: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: 'white',
    borderRadius: 32,
    paddingHorizontal: 18,
    paddingVertical: 14,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  item: {
    alignItems: 'center',
    gap: 4,
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#D4537E',
  },
});
