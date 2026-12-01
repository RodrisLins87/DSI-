import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { urlDoArquivo } from '../lib/supabase';
import { ArquivoLaudo } from '../lib/arquivosLaudo';
import { FONT } from '../global/fonts';

/**
 * Visualizador de anexos de laudo dentro do app (sem abrir o navegador).
 * Carrossel horizontal com imagens (zoom por pinça e toque duplo) e PDFs
 * (leitor embutido com pdf.js em uma WebView, com rolagem vertical).
 *
 * Uso:
 *   <VisualizadorLaudo
 *     visible={anexos !== null}
 *     arquivos={anexos ?? []}
 *     onFechar={() => setAnexos(null)}
 *   />
 */
interface Props {
  visible: boolean;
  arquivos: ArquivoLaudo[];
  indiceInicial?: number;
  onFechar: () => void;
}

const ZOOM_MAXIMO = 4;
const ZOOM_DUPLO_TOQUE = 2.5;

function limitar(valor: number, minimo: number, maximo: number) {
  'worklet';
  return Math.min(Math.max(valor, minimo), maximo);
}

/* ------------------------------ Imagem com zoom ------------------------------ */

function ImagemComZoom({
  uri,
  largura,
  altura,
  onZoom,
  onErro,
}: {
  uri: string;
  largura: number;
  altura: number;
  onZoom: (ativo: boolean) => void;
  onErro: () => void;
}) {
  const escala = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const [ampliada, setAmpliada] = useState(false);
  const [carregando, setCarregando] = useState(true);

  function avisar(ativo: boolean) {
    setAmpliada(ativo);
    onZoom(ativo);
  }

  const pinca = usePinchGesture({
    onUpdate: (e) => {
      escala.value = limitar(escala.value * e.scaleChange, 1, ZOOM_MAXIMO);
    },
    onDeactivate: () => {
      if (escala.value <= 1.02) {
        escala.value = withTiming(1);
        tx.value = withTiming(0);
        ty.value = withTiming(0);
        scheduleOnRN(avisar, false);
      } else {
        scheduleOnRN(avisar, true);
      }
    },
  });

  // O arrastar só fica ativo com a imagem ampliada; sem zoom, o deslize vai para o carrossel
  const arrasta = usePanGesture({
    enabled: ampliada,
    averageTouches: true,
    onUpdate: (e) => {
      const maxX = (largura * (escala.value - 1)) / 2;
      const maxY = (altura * (escala.value - 1)) / 2;
      tx.value = limitar(tx.value + e.changeX, -maxX, maxX);
      ty.value = limitar(ty.value + e.changeY, -maxY, maxY);
    },
  });

  const duploToque = useTapGesture({
    numberOfTaps: 2,
    onDeactivate: () => {
      if (escala.value > 1.02) {
        escala.value = withTiming(1);
        tx.value = withTiming(0);
        ty.value = withTiming(0);
        scheduleOnRN(avisar, false);
      } else {
        escala.value = withTiming(ZOOM_DUPLO_TOQUE);
        scheduleOnRN(avisar, true);
      }
    },
  });

  const gesto = useSimultaneousGestures(pinca, arrasta, duploToque);

  const estilo = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: escala.value }],
  }));

  return (
    <View style={{ width: largura, height: altura, overflow: 'hidden' }}>
      <GestureDetector gesture={gesto}>
        <Animated.View style={[{ width: largura, height: altura }, estilo]}>
          <Image
            source={{ uri }}
            style={{ width: largura, height: altura }}
            resizeMode="contain"
            onLoadEnd={() => setCarregando(false)}
            onError={onErro}
          />
        </Animated.View>
      </GestureDetector>
      {carregando && (
        <View style={estilos.carregandoCentro} pointerEvents="none">
          <ActivityIndicator size="large" color="#FFFFFF" />
        </View>
      )}
    </View>
  );
}

/* ---------------------------------- Leitor PDF ---------------------------------- */

const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174';

function htmlDoPdf(url: string): string {
  // JSON.stringify protege as aspas; trocar "<" evita fechar o <script> por engano
  const urlSegura = JSON.stringify(url).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5, user-scalable=yes">
<style>
  html, body { margin: 0; padding: 0; background: #525659; }
  canvas { display: block; margin: 8px auto; background: #fff; }
  #msg { color: #fff; font-family: sans-serif; text-align: center; padding: 24px; }
</style>
<script src="${PDFJS}/pdf.min.js"></script>
</head>
<body>
<div id="msg">Carregando PDF...</div>
<div id="paginas"></div>
<script>
  function enviar(o) { window.ReactNativeWebView.postMessage(JSON.stringify(o)); }
  (async function () {
    try {
      pdfjsLib.GlobalWorkerOptions.workerSrc = "${PDFJS}/pdf.worker.min.js";
      var pdf = await pdfjsLib.getDocument({ url: ${urlSegura} }).promise;
      var largura = document.body.clientWidth - 16;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var container = document.getElementById('paginas');
      for (var i = 1; i <= pdf.numPages; i++) {
        var pagina = await pdf.getPage(i);
        var base = pagina.getViewport({ scale: 1 });
        var fator = largura / base.width;
        var vp = pagina.getViewport({ scale: fator * dpr });
        var canvas = document.createElement('canvas');
        canvas.width = vp.width;
        canvas.height = vp.height;
        canvas.style.width = largura + 'px';
        canvas.style.height = (vp.height / dpr) + 'px';
        container.appendChild(canvas);
        await pagina.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        if (i === 1) { document.getElementById('msg').style.display = 'none'; enviar({ tipo: 'pronto', paginas: pdf.numPages }); }
      }
    } catch (e) {
      enviar({ tipo: 'erro', mensagem: String(e && e.message ? e.message : e) });
    }
  })();
</script>
</body>
</html>`;
}

function LeitorPdf({
  url,
  largura,
  altura,
  onErro,
}: {
  url: string;
  largura: number;
  altura: number;
  onErro: () => void;
}) {
  const html = useMemo(() => htmlDoPdf(url), [url]);
  const [carregando, setCarregando] = useState(true);

  return (
    <View style={{ width: largura, height: altura, backgroundColor: '#525659' }}>
      <WebView
        originWhitelist={['*']}
        source={{ html }}
        javaScriptEnabled
        mixedContentMode="always"
        style={{ flex: 1, backgroundColor: '#525659' }}
        onMessage={(ev) => {
          try {
            const msg = JSON.parse(ev.nativeEvent.data);
            if (msg.tipo === 'pronto') setCarregando(false);
            if (msg.tipo === 'erro') {
              console.log('Erro no leitor de PDF:', msg.mensagem);
              onErro();
            }
          } catch {
            // mensagem inesperada: ignora
          }
        }}
        onError={onErro}
        onHttpError={onErro}
      />
      {carregando && (
        <View style={estilos.carregandoCentro} pointerEvents="none">
          <ActivityIndicator size="large" color="#FFFFFF" />
        </View>
      )}
    </View>
  );
}

/* --------------------------------- Item do carrossel --------------------------------- */

function ItemArquivo({
  arquivo,
  largura,
  altura,
  onZoom,
}: {
  arquivo: ArquivoLaudo;
  largura: number;
  altura: number;
  onZoom: (ativo: boolean) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [erro, setErro] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let vivo = true;
    setUrl(null);
    setErro(false);
    (async () => {
      try {
        const resolvida = arquivo.url ?? (arquivo.caminho ? await urlDoArquivo(arquivo.caminho) : null);
        if (!resolvida) throw new Error('Arquivo sem endereço');
        if (vivo) setUrl(resolvida);
      } catch (e) {
        console.log('Erro ao obter o arquivo do laudo', e);
        if (vivo) setErro(true);
      }
    })();
    return () => {
      vivo = false;
    };
  }, [arquivo, tentativa]);

  if (erro) {
    return (
      <View style={[estilos.centro, { width: largura, height: altura }]}>
        <MaterialIcons name="error-outline" size={40} color="#FFFFFF" />
        <Text style={estilos.erroTexto}>Não foi possível carregar este arquivo.</Text>
        <TouchableOpacity style={estilos.botaoTentar} onPress={() => setTentativa((t) => t + 1)}>
          <Text style={estilos.botaoTentarTexto}>Tentar novamente</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!url) {
    return (
      <View style={[estilos.centro, { width: largura, height: altura }]}>
        <ActivityIndicator size="large" color="#FFFFFF" />
      </View>
    );
  }

  if (arquivo.tipo === 'pdf') {
    return <LeitorPdf url={url} largura={largura} altura={altura} onErro={() => setErro(true)} />;
  }

  return (
    <ImagemComZoom
      uri={url}
      largura={largura}
      altura={altura}
      onZoom={onZoom}
      onErro={() => setErro(true)}
    />
  );
}

/* ------------------------------------ Visualizador ------------------------------------ */

export default function VisualizadorLaudo({ visible, arquivos, indiceInicial = 0, onFechar }: Props) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const listaRef = useRef<FlatList<ArquivoLaudo>>(null);
  const [area, setArea] = useState<{ largura: number; altura: number } | null>(null);
  const [indice, setIndice] = useState(indiceInicial);
  const [zoomAtivo, setZoomAtivo] = useState(false);

  useEffect(() => {
    if (visible) {
      setIndice(indiceInicial);
      setZoomAtivo(false);
    }
  }, [visible, indiceInicial]);

  function aoTerminarScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    if (!area) return;
    setIndice(Math.round(e.nativeEvent.contentOffset.x / area.largura));
  }

  const atual = arquivos[indice];
  const titulo = atual?.nome ?? 'Anexo';

  return (
    <Modal visible={visible} animationType="fade" statusBarTranslucent onRequestClose={onFechar}>
      <StatusBar barStyle="light-content" />
      {/* Dentro do Modal, o Gesture Handler precisa de uma raiz própria (necessário no Android) */}
      <GestureHandlerRootView style={estilos.raiz}>
        <View style={[estilos.cabecalho, { paddingTop: insets.top + 8 }]}>
          <TouchableOpacity style={estilos.botaoFechar} onPress={onFechar} hitSlop={12}>
            <MaterialIcons name="close" size={26} color="#FFFFFF" />
          </TouchableOpacity>
          <Text style={estilos.titulo} numberOfLines={1}>
            {titulo}
          </Text>
          {arquivos.length > 1 && (
            <Text style={estilos.contador}>
              {indice + 1} de {arquivos.length}
            </Text>
          )}
        </View>

        <View
          style={estilos.area}
          onLayout={(e) =>
            setArea({ largura: e.nativeEvent.layout.width, altura: e.nativeEvent.layout.height })
          }
        >
          {area && (
            <FlatList
              ref={listaRef}
              data={arquivos}
              keyExtractor={(_, i) => String(i)}
              horizontal
              pagingEnabled
              scrollEnabled={!zoomAtivo}
              showsHorizontalScrollIndicator={false}
              initialScrollIndex={Math.min(indiceInicial, Math.max(arquivos.length - 1, 0))}
              getItemLayout={(_, i) => ({ length: area.largura, offset: area.largura * i, index: i })}
              onMomentumScrollEnd={aoTerminarScroll}
              windowSize={3}
              renderItem={({ item }) => (
                <ItemArquivo
                  arquivo={item}
                  largura={area.largura}
                  altura={area.altura}
                  onZoom={setZoomAtivo}
                />
              )}
              ListEmptyComponent={
                <View style={[estilos.centro, { width: area.largura, height: area.altura }]}>
                  <Text style={estilos.erroTexto}>Este laudo não possui anexos.</Text>
                </View>
              }
            />
          )}
        </View>

        <View style={[estilos.rodape, { paddingBottom: insets.bottom + 12, width }]}>
          {arquivos.length > 1 &&
            arquivos.map((_, i) => (
              <View key={i} style={[estilos.ponto, i === indice && estilos.pontoAtivo]} />
            ))}
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const estilos = StyleSheet.create({
  raiz: { flex: 1, backgroundColor: '#101820' },
  cabecalho: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: '#101820',
  },
  botaoFechar: { marginRight: 12 },
  titulo: { flex: 1, fontFamily: FONT.semibold, fontSize: 15, color: '#FFFFFF' },
  contador: { fontFamily: FONT.regular, fontSize: 13, color: '#D3E4FE', marginLeft: 12 },
  area: { flex: 1 },
  centro: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  carregandoCentro: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  erroTexto: {
    fontFamily: FONT.regular,
    fontSize: 14,
    color: '#FFFFFF',
    textAlign: 'center',
    marginTop: 12,
  },
  botaoTentar: {
    marginTop: 16,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FFFFFF',
  },
  botaoTentarTexto: { fontFamily: FONT.semibold, fontSize: 13, color: '#FFFFFF' },
  rodape: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    paddingTop: 12,
    backgroundColor: '#101820',
    minHeight: 20,
  },
  ponto: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#5B6670' },
  pontoAtivo: { width: 18, backgroundColor: '#FFFFFF' },
});