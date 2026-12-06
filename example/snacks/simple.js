// Expo Snack SDK 58: react-native-looped-carousel@0.2.0-beta.3,
// react-native-safe-area-context@~5.11.1
import { useState } from 'react';
import { Text, View } from 'react-native';
import Carousel from 'react-native-looped-carousel';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

const colors = ['#BADA55', 'red', 'blue'];
const fill = { flex: 1 };

export default function App() {
  const [size, setSize] = useState(null);

  function measure({
    nativeEvent: {
      layout: { width, height }
    }
  }) {
    setSize(width > 0 && height > 0 ? { width, height } : null);
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={fill}>
        <View style={fill} onLayout={measure}>
          {size && (
            <Carousel
              style={size}
              currentPage={2} // Zero-based: start on slide 3.
              autoplay
              delay={2000}
              isLooped
              pageInfo
              onAnimateNextPage={page => globalThis.console.log(page)}
            >
              {colors.map((backgroundColor, index) => (
                <View key={backgroundColor} style={[size, { backgroundColor }]}>
                  <Text>{index + 1}</Text>
                </View>
              ))}
            </Carousel>
          )}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
