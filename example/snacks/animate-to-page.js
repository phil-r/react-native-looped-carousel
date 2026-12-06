// Expo Snack SDK 58: react-native-looped-carousel@0.2.0-beta.4,
// react-native-safe-area-context@~5.11.1
import { useRef, useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, View } from 'react-native';
import Carousel from 'react-native-looped-carousel';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

export default function App() {
  const carousel = useRef(null);
  const [pageCount, setPageCount] = useState(1);
  const [isLooped, setIsLooped] = useState(false);

  function addPage() {
    setPageCount(count => count + 1);
  }

  function removePage() {
    setPageCount(count => Math.max(0, count - 1));
  }

  function animateToPage(index) {
    carousel.current?.animateToPage(index); // Page indices are zero-based.
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.fill}>
        <Button
          title={`Looping: ${isLooped ? 'On' : 'Off'}`}
          accessibilityLabel={isLooped ? 'Turn looping off' : 'Turn looping on'}
          onPress={() => setIsLooped(value => !value)}
          color="#174e85"
        />
        {pageCount === 0 ? (
          <View style={styles.empty}>
            <Text>Pages length: 0</Text>
            <Button title="Add Page" onPress={addPage} color="#174e85" />
          </View>
        ) : (
          <Carousel
            ref={carousel}
            style={styles.fill}
            autoplay={false}
            isLooped={isLooped}
            arrows
            leftArrowText="‹"
            rightArrowText="›"
            arrowStyle={styles.arrow}
            leftArrowStyle={styles.arrowText}
            rightArrowStyle={styles.arrowText}
            pageInfo
            onAnimateNextPage={page =>
              globalThis.console.log(`onAnimateNextPage ${page}`)
            }
          >
            {Array.from({ length: pageCount }, (_, index) => (
              <View
                key={index}
                style={[
                  styles.fill,
                  { backgroundColor: index === 0 ? '#BADA55' : 'lightblue' }
                ]}
              >
                <ScrollView
                  nestedScrollEnabled
                  style={styles.controls}
                  contentContainerStyle={styles.controlsContent}
                >
                  <Text style={styles.pageLabel}>Page {index}</Text>
                  <Button title="Add Page" onPress={addPage} color="#174e85" />
                  <Button
                    title="Remove Page"
                    onPress={removePage}
                    color="#174e85"
                  />
                  <Text>Pages length: {pageCount}</Text>
                  {Array.from({ length: pageCount }, (_, target) => (
                    <Button
                      key={target}
                      title={`Animate to page ${target}`}
                      onPress={() => animateToPage(target)}
                      color="#174e85"
                    />
                  ))}
                </ScrollView>
              </View>
            ))}
          </Carousel>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  controls: { marginHorizontal: 48, marginBottom: 48 },
  controlsContent: { paddingVertical: 16, gap: 12 },
  pageLabel: { fontSize: 20, fontWeight: '600' },
  arrow: { alignItems: 'center' },
  arrowText: { color: '#15263b', fontSize: 30 }
});
