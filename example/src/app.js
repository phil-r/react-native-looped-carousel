import { useRef, useState } from 'react';
import { Button, StyleSheet, Text, View } from 'react-native';
import Carousel from 'react-native-looped-carousel';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

const colors = ['#216650', '#ad392f', '#2958a3'];

export default function App() {
  const carousel = useRef(null);
  const [size, setSize] = useState(null);

  function goToSecondSlide() {
    carousel.current?.animateToPage(1); // Page indices are zero-based.
  }

  function measure({
    nativeEvent: {
      layout: { width, height }
    }
  }) {
    setSize(width > 0 && height > 0 ? { width, height } : null);
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.fill}>
        <View style={styles.fill} onLayout={measure}>
          {size && (
            <Carousel ref={carousel} style={size} autoplay={false} pageInfo>
              {colors.map((backgroundColor, index) => (
                <View
                  key={backgroundColor}
                  style={[styles.slide, size, { backgroundColor }]}
                >
                  <Text style={styles.number}>{index + 1}</Text>
                </View>
              ))}
            </Carousel>
          )}
        </View>
        <View style={styles.controls}>
          <Button
            title="Go to slide 2"
            onPress={goToSecondSlide}
            disabled={!size}
          />
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#fff' },
  controls: { padding: 8 },
  slide: { alignItems: 'center', justifyContent: 'center' },
  number: { color: '#fff', fontSize: 48 }
});
