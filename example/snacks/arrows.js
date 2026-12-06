// Expo Snack SDK 58: react-native-looped-carousel@0.2.0-beta.1,
// react-native-safe-area-context@~5.11.1
import { useState } from 'react';
import { Text, View } from 'react-native';
import Carousel from 'react-native-looped-carousel';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

const palette = [
  '#F44336',
  '#E91E63',
  '#9C27B0',
  '#673AB7',
  '#3F51B5',
  '#2196F3',
  '#03A9F4',
  '#00BCD4',
  '#009688',
  '#4CAF50',
  '#8BC34A',
  '#CDDC39',
  '#FFEB3B',
  '#FFC107',
  '#FF9800',
  '#FF5722',
  '#795548',
  '#9E9E9E',
  '#607D8B'
];
const fill = { flex: 1 };
const arrowTextStyle = { color: 'white', fontSize: 22, margin: 20 };

export default function App() {
  const [size, setSize] = useState(null);
  // Pick colors once so resizing doesn't change them.
  const [colors] = useState(() =>
    Array.from(
      { length: 3 },
      () => palette[Math.floor(Math.random() * palette.length)]
    )
  );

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
              arrows
              leftArrowText="＜"
              leftArrowStyle={arrowTextStyle}
              rightArrowText="＞"
              rightArrowStyle={arrowTextStyle}
              pageInfo
              isLooped={false}
              autoplay={false}
              onAnimateNextPage={page => globalThis.console.log(page)}
            >
              {colors.map((backgroundColor, index) => (
                <View key={index} style={[size, { backgroundColor }]}>
                  <Text style={{ fontSize: 22 }}>{index}</Text>
                </View>
              ))}
            </Carousel>
          )}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
