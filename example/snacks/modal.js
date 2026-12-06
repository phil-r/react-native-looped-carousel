// Expo Snack SDK 58: react-native-looped-carousel@0.2.0-beta.3,
// react-native-safe-area-context@~5.11.1
import { useState } from 'react';
import { Button, Modal, StyleSheet, Text, View } from 'react-native';
import Carousel from 'react-native-looped-carousel';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

export default function App() {
  const [visible, setVisible] = useState(false);
  const [pageCount, setPageCount] = useState(1);
  const [presentation, setPresentation] = useState(0);

  function showModal() {
    setPresentation(previous => previous + 1);
    setVisible(true);
  }

  function hideModal() {
    setVisible(false);
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen}>
        <View style={styles.controls}>
          <Button title="Show Modal" onPress={showModal} />
          <Button
            title="Add Page"
            onPress={() => setPageCount(count => count + 1)}
          />
        </View>
        <Modal
          animationType="slide"
          visible={visible}
          onRequestClose={hideModal}
        >
          <SafeAreaProvider>
            <SafeAreaView style={styles.screen}>
              {/* currentPage sets the starting page of each new presentation. */}
              <Carousel
                key={presentation}
                style={styles.fill}
                autoplay={false}
                pageInfo
                currentPage={pageCount - 1}
              >
                {Array.from({ length: pageCount }, (_, index) => (
                  <View
                    key={index}
                    style={[
                      styles.slide,
                      { backgroundColor: index === 0 ? '#BADA55' : 'lightblue' }
                    ]}
                  >
                    <Text style={styles.pageTitle}>Page {index + 1}</Text>
                    <Button title="Hide Modal" onPress={hideModal} />
                  </View>
                ))}
              </Carousel>
            </SafeAreaView>
          </SafeAreaProvider>
        </Modal>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  fill: { flex: 1 },
  controls: { gap: 12, padding: 16 },
  slide: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  pageTitle: { color: '#222', fontSize: 24, fontWeight: '600' }
});
